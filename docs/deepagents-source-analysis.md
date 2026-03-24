# deepagents 源码分析

> 版本：`deepagents@0.0.2`  
> 仓库：[github.com/langchain-ai/deepagentsjs](https://github.com/langchain-ai/deepagentsjs)  
> 分析日期：2026-03-24

---

## 一、背景与定位

使用 LLM 在循环中调用工具，是最简单的 Agent 实现形式（ReAct Agent）。然而这种"浅层 Agent"在面对**多步骤、长周期、需要规划**的复杂任务时容易失控：它往往会跳过规划直接行动，在上下文窗口中积累大量无用消息，或者在子任务之间丢失中间结果。

`deepagents` 的 README 在第一段就点明了它的设计哲学：

> *"Deep Research、Manus、Claude Code 等应用通过四样东西绕过了这个限制：**规划工具、子代理、文件系统访问、详细提示词**。`deepagents` 把这四样东西以通用方式实现，让你可以轻松为自己的应用创建 Deep Agent。"*

`deepagents` 是这四样东西的 TypeScript 实现，也是 LangChain 官方 Python 版 [hwchase17/deepagents](https://github.com/hwchase17/deepagents) 的 1:1 移植。

---

## 二、模块结构

```
deepagents/dist/
├── index.js          # 入口，统一导出所有公共 API
├── graph.js          # ★ createDeepAgent 核心实现
├── subAgent.js       # ★ createTaskTool + 子代理调度逻辑
├── state.js          # 状态定义（DeepAgentState + Reducer）
├── tools.js          # 内置工具（write_todos / read_file / write_file / edit_file / ls）
├── model.js          # 默认模型配置（claude-sonnet-4）
├── interrupt.js      # 人工审批中断钩子
└── prompts.js        # 所有 Prompt 字符串常量
```

公共 API 导出一览：

```ts
export { createDeepAgent }         // 主入口
export { createTaskTool }          // 子代理调度工具工厂
export { getDefaultModel }         // 默认模型
export { writeTodos, readFile, writeFile, editFile, ls }  // 内置工具
export { DeepAgentState, fileReducer }                    // 状态与 Reducer
export type { SubAgent, Todo, DeepAgentStateType, ... }   // 类型定义
```

---

## 三、`createDeepAgent` 详解

### 3.1 函数签名

```ts
function createDeepAgent<StateSchema, ContextSchema>(
  params?: CreateDeepAgentParams<StateSchema, ContextSchema>
): CompiledStateGraph
```

**参数（`CreateDeepAgentParams`）：**

| 参数 | 类型 | 说明 |
|---|---|---|
| `tools` | `StructuredTool[]` | 用户自定义工具 |
| `instructions` | `string` | 自定义系统提示词 |
| `model` | `LanguageModelLike` | LLM 模型（默认 claude-sonnet-4） |
| `subagents` | `SubAgent[]` | 子代理定义数组 |
| `stateSchema` | `ZodObject` | 自定义状态扩展 |
| `contextSchema` | `AnyAnnotationRoot` | 上下文 Schema |
| `postModelHook` | `PostModelHook` | 模型调用后钩子 |
| `interruptConfig` | `ToolInterruptConfig` | 工具级人工审批配置（与 postModelHook 互斥） |
| `builtinTools` | `string[]` | 按名称过滤启用的内置工具 |

### 3.2 执行流程（`graph.js`）

```
createDeepAgent(params)
  │
  ├─ 1. 处理 stateSchema
  │     └─ 若传入自定义 schema，则 DeepAgentState.extend(shape) 合并
  │
  ├─ 2. 筛选内置工具
  │     └─ 若指定了 builtinTools，按名称过滤；否则全部启用
  │        内置工具集：[writeTodos, readFile, writeFile, editFile, ls]
  │
  ├─ 3. 合并工具
  │     └─ allTools = [...selectedBuiltinTools, ...userTools]
  │
  ├─ 4. 若 subagents.length > 0，创建 task 工具
  │     ├─ 构造 toolsMap（工具名 → 工具实例）
  │     ├─ createTaskTool({ subagents, tools: toolsMap, model, stateSchema })
  │     └─ taskTool 追加到 allTools
  │
  ├─ 5. 构建最终系统提示
  │     └─ finalInstructions = (userInstructions ?? "") + BASE_PROMPT
  │
  ├─ 6. 处理 postModelHook（二选一）
  │     ├─ postModelHook 存在 → 直接使用
  │     ├─ interruptConfig 非空 → createInterruptHook() 生成钩子
  │     └─ 两者同时存在 → 抛出错误
  │
  └─ 7. return createReactAgent({ llm, tools, stateSchema, messageModifier, ... })
```

**关键结论：`createDeepAgent` 本质上是 `createReactAgent` 的增强封装。** 它不引入新的图结构，差别完全在于注入了什么工具和什么提示词。

### 3.3 BASE_PROMPT（规划约束）

`BASE_PROMPT` 会被拼接到每个 Agent 的系统提示末尾，核心内容如下：

```
You have access to a number of standard tools

## `write_todos`
You have access to the `write_todos` tools to help you manage and plan tasks.
Use these tools VERY frequently...
These tools are also EXTREMELY helpful for planning tasks, and for breaking down
larger complex tasks into smaller steps.
If you do not use this tool when planning, you may forget to do important tasks
- and that is unacceptable.

## `task`
When doing web search, prefer to use the `task` tool in order to reduce context usage.
```

这段提示词的作用是**通过语言强制约束** LLM：复杂任务必须使用 `write_todos` 进行规划，不规划是"不可接受的"。

---

## 四、状态设计（`state.js`）

### 4.1 `DeepAgentState`

```ts
const DeepAgentState = MessagesZodState.extend({
  todos: withLangGraph(z.custom(), { reducer: { fn: todoReducer } }),
  files: withLangGraph(z.custom(), { reducer: { fn: fileReducer } }),
})
```

在 LangGraph 的消息状态基础上，新增了两个通道：

| 字段 | 类型 | Reducer 策略 | 用途 |
|---|---|---|---|
| `messages` | `BaseMessage[]` | 追加式（内置） | 对话消息历史 |
| `todos` | `Todo[]` | **完全替换** | 任务规划列表 |
| `files` | `Record<string, string>` | **合并式** | 内存虚拟文件系统 |

### 4.2 Reducer 策略详解

**todoReducer（完全替换）：**
```ts
function todoReducer(left, right) {
  if (right != null) return right;  // 新值直接覆盖
  return left || [];
}
```
每次调用 `write_todos` 都会替换整个 Todo 列表，Agent 需要传入完整的当前任务状态。

**fileReducer（合并式）：**
```ts
function fileReducer(left, right) {
  if (left == null) return right || {};
  if (right == null) return left;
  return { ...left, ...right };  // 新文件合并，同名文件覆盖
}
```
写文件是增量操作，不会清空已有文件，支持多步骤累积构建内容。

### 4.3 `Todo` 类型

```ts
interface Todo {
  content: string;
  status: "pending" | "in_progress" | "completed";
}
```

规则：同时只允许一个任务处于 `in_progress`，完成后立即标记为 `completed`。

---

## 五、内置工具详解（`tools.js`）

所有内置工具都通过 `getCurrentTaskInput()` 读取当前 state，通过 `Command` 对象更新 state，而不是直接操作外部系统。

### 5.1 `write_todos` —— 规划核心

```ts
const writeTodos = tool((input, config) => {
  return new Command({
    update: {
      todos: input.todos,
      messages: [new ToolMessage({ content: `Updated todo list to ...`, tool_call_id: ... })],
    },
  });
}, { name: "write_todos", description: WRITE_TODOS_DESCRIPTION, ... })
```

`WRITE_TODOS_DESCRIPTION` 是一段极为详细的工具使用说明（约 165 行），包含：
- **何时使用**：3 步以上的复杂任务、多任务列表
- **何时不用**：单步简单任务、纯对话查询
- **状态管理规则**：同时只有一个 `in_progress`，完成立即标记
- **带 `<reasoning>` 的具体示例**：帮助 LLM 更准确地判断是否需要规划

### 5.2 虚拟文件系统（read / write / edit / ls）

`files` 字段是存在 `state` 中的**内存虚拟文件系统**，key 为文件路径字符串，value 为文件内容字符串。四个工具对应 CRUD 操作：

| 工具 | 操作 | 特点 |
|---|---|---|
| `ls` | 列出所有文件 | 返回 `Object.keys(state.files)` |
| `read_file` | 读取文件内容 | 支持 `offset`/`limit` 分页，超长行截断，`cat -n` 格式输出 |
| `write_file` | 写入/覆盖文件 | 更新 `state.files` |
| `edit_file` | 精确字符串替换 | 检查唯一性，支持 `replace_all` |

**虚拟文件系统的意义：** Agent 可以把中间结果"存档"到 state，避免消息历史无限膨胀，也使子代理可以继承父代理积累的文件内容。

---

## 六、子代理机制（`subAgent.js`）

这是 Deep Agent 与普通 ReAct Agent 最核心的差异所在。

### 6.1 `SubAgent` 接口

```ts
interface SubAgent {
  name: string;         // 唯一标识名称（用于调用时的 subagent_type 参数）
  description: string;  // 出现在 task 工具描述中，帮助主 Agent 选择
  prompt: string;       // 该子代理的系统提示词
  tools?: string[];     // 子代理可用工具名列表（不传则继承全部工具）
}
```

### 6.2 `createTaskTool` 预构建阶段

```ts
// 初始化时执行（非运行时）
for (const subagent of subagents) {
  const subagentTools = subagent.tools
    ? subagent.tools.map(name => allTools[name])  // 按名称解析
    : Object.values(allTools);                     // 未指定则继承全部

  const reactAgent = createReactAgent({
    llm: model,
    tools: subagentTools,
    stateSchema,
    messageModifier: subagent.prompt,
  });
  agentsMap.set(subagent.name, reactAgent);
}
```

每个子代理都是一个完整的、预先创建好的 `ReactAgent`，启动时只需从 `agentsMap` 中查找即可。

### 6.3 `task` 工具运行时调用

```ts
tool(async (input, config) => {
  const { description, subagent_type } = input;
  const reactAgent = agentsMap.get(subagent_type);

  // 继承父 Agent 的完整 state
  const currentState = getCurrentTaskInput();
  const modifiedState = {
    ...currentState,
    messages: [{ role: "user", content: description }],  // 替换消息为子任务描述
  };

  const result = await reactAgent.invoke(modifiedState, config);

  // 通过 Command 把结果回写父 Agent 的 state
  return new Command({
    update: {
      files: result.files || {},
      messages: [new ToolMessage({ content: result.messages.slice(-1)[0]?.content })],
    },
  });
})
```

**状态继承与回写机制：**

```
父 Agent state（含 files、todos、messages）
    │
    │  getCurrentTaskInput() 读取完整 state
    ▼
子 Agent 执行（messages 被替换为子任务描述，files 保留）
    │
    │  reactAgent.invoke(modifiedState)
    ▼
子 Agent 结果
    │
    │  Command({ update: { files, messages } })
    ▼
父 Agent state 更新（files 合并，messages 追加 ToolMessage）
```

这种机制保证了：
1. 子代理可以读取父代理积累的文件内容
2. 子代理的执行结果（文件 + 最后一条消息）自动回流到父代理的状态

### 6.4 `task` 工具描述的动态生成

```ts
description: TASK_DESCRIPTION_PREFIX.replace(
  "{other_agents}",
  subagents.map(a => `- ${a.name}: ${a.description}`).join("\n")
) + TASK_DESCRIPTION_SUFFIX
```

`TASK_DESCRIPTION_PREFIX` 和 `TASK_DESCRIPTION_SUFFIX` 是详细的使用指南（参考了 Claude Code 等产品的 prompt 设计），包含何时用、何时不用、并发调用建议等。

---

## 七、人工审批中断（`interrupt.js`）

通过 `interruptConfig` 可以对指定工具注入人工审批节点：

```ts
createDeepAgent({
  ...
  interruptConfig: {
    "write_file": true,         // 写文件前需要人工确认
    "internet_search": {        // 搜索前需要确认（自定义配置）
      allow_accept: true,
      allow_edit: true,
      allow_respond: true,
    },
  },
})
```

**工作原理（`postModelHook`）：**

```
LLM 输出 → postModelHook 执行
  └─ 检查 tool_calls 中是否有需要审批的工具
  └─ 调用 interrupt([request]) 暂停图执行，等待人工响应
  └─ 响应类型：
       ├─ "accept"   → 继续执行，tool_call 原样保留
       ├─ "edit"     → 修改 args 后继续执行
       └─ "response" → 直接插入 ToolMessage，跳过实际工具执行
```

当前限制：每次最多只支持一个工具需要 `interrupt`（多工具同时触发会抛出错误）。

---

## 八、默认模型（`model.js`）

```ts
export function getDefaultModel() {
  return new ChatAnthropic({
    model: "claude-sonnet-4-20250514",
    maxTokens: 4096,
  });
}
```

默认使用 Anthropic 的 Claude Sonnet 4。本示例工程通过 `DEEP_AGENT_MODEL` 环境变量将其替换为 OpenAI 模型。

---

## 九、整体架构图

```
createDeepAgent()
    │
    ├─── DeepAgentState（LangGraph Zod State）
    │         ├─ messages  → 追加式（消息历史）
    │         ├─ todos     → 完全替换式（任务规划列表）
    │         └─ files     → 合并式（内存虚拟文件系统）
    │
    ├─── 内置工具层
    │         ├─ write_todos  → 更新 state.todos（规划工具）
    │         ├─ read_file    → 读 state.files
    │         ├─ write_file   → 写 state.files
    │         ├─ edit_file    → 精确替换 state.files 中的内容
    │         └─ ls           → 列举 state.files
    │
    ├─── 用户工具层
    │         └─ internet_search（本示例：Tavily 联网搜索）
    │
    ├─── task 工具（若配置了 subagents）
    │         └─ createTaskTool()
    │               ├─ 预建 agentsMap（name → ReactAgent）
    │               └─ 运行时：invoke subAgent → Command 回写 files + messages
    │
    ├─── BASE_PROMPT（注入 messageModifier）
    │         └─ 强制要求频繁使用 write_todos 进行规划
    │
    └─── createReactAgent()（LangGraph prebuilt）
              └─ 返回 CompiledStateGraph（工具调用循环图）
```

---

## 十、Deep Agent vs 普通 ReAct Agent

| 维度 | 普通 ReAct Agent | Deep Agent |
|---|---|---|
| **规划** | LLM 自发（停留在 context 里） | 强制外化到 `state.todos`（持久化、可观测） |
| **任务分解** | 自己执行所有工具调用 | 可以通过 `task` 工具委派给专职子代理 |
| **中间结果** | 全在消息历史里（context 越来越长） | 存入 `state.files`（随时读取，不膨胀 context） |
| **状态共享** | 无 | 父子代理通过 `state` 共享文件和上下文 |
| **人工介入** | 无原生支持 | `interruptConfig` 对指定工具暂停等待审批 |
| **可观测性** | 只有消息历史 | todos + files + 消息历史，三维可观测 |

---

## 十一、设计哲学总结

`deepagents` 的核心洞察是：**LLM 本身有规划能力，但缺乏"被逼着去规划"的外部约束**。它通过以下四个机制将这种约束落地：

1. **`write_todos`（规划工具）**：给 LLM 一个外部记事本，强迫它把计划写出来，而不是只在脑子里转。
2. **`task`（子代理工具）**：允许主代理把复杂子任务委派给专职代理，降低单个代理的认知负担，也避免上下文污染。
3. **`files`（虚拟文件系统）**：提供跨步骤、跨代理的中间结果持久化机制，避免消息历史无限膨胀。
4. **详细 Prompt（BASE_PROMPT + WRITE_TODOS_DESCRIPTION）**：通过大量示例和规则，让 LLM 知道何时该规划、怎么规划。

这四样东西合力，把"浅层工具循环"升级为"有规划、有分工、有记忆的深度代理"。
