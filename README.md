# Deep Agents Example

这个工程按 LangChain 官方最新 JavaScript deep agents 文档初始化，提供了一个最小可运行的 TypeScript 示例。

## 当前采用的官方能力

- `createDeepAgent` 作为主入口
- 内置规划能力和文件系统能力
- Tavily 搜索工具，和官方 quickstart 的研究型示例保持一致
- 一个 `researcher` 子代理，方便演示 subagent
- `invoke` 普通调用模式
- `stream` 流式输出模式，并开启 `subgraphs: true`

## 环境要求

- Node.js `>= 18`
- 一个可用的 OpenAI API Key
- 一个 Tavily API Key（用于联网搜索）

当前机器上的 Node 版本是 `16.19.1`，不能直接运行最新 LangChain.js / deep agents。建议先切到 Node 18 或 20。

## 安装

```bash
npm install
```

## 配置

```bash
cp .env.example .env
```

然后填写：

```bash
OPENAI_API_KEY=your_openai_api_key
DEEP_AGENT_MODEL=openai:gpt-5
TAVILY_API_KEY=your_tavily_api_key
```

如果你想切换模型，可以把 `DEEP_AGENT_MODEL` 改成其他支持 tool calling 的模型标识。

## 运行

普通调用：

```bash
npm run start -- "请帮我规划一个基于 deep agents 的知识库问答项目"
```

流式输出：

```bash
npm run stream -- "请总结 deep agents 和普通 tool-calling agent 的区别"
```

## 代码结构

- `src/agent.ts`：创建 deep agent 和子代理
- `src/tools.ts`：Tavily 搜索工具
- `src/index.ts`：普通调用入口
- `src/stream.ts`：流式输出入口
- `src/utils.ts`：命令行参数和消息格式化

## 参考

- [LangChain Deep Agents JavaScript Quickstart](https://docs.langchain.com/oss/javascript/deepagents/quickstart)
- [LangChain Deep Agents JavaScript Customization](https://docs.langchain.com/oss/javascript/deepagents/customization)
- [LangChain Deep Agents JavaScript Streaming](https://docs.langchain.com/oss/javascript/deepagents/streaming/overview)
