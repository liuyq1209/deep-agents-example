import "dotenv/config";

import { createDeepAgent, type SubAgent } from "deepagents";
import { internetSearchTool } from "./tools.js";

const DEFAULT_MODEL = process.env.DEEP_AGENT_MODEL ?? "openai:gpt-5";

const researcherSubagent: SubAgent = {
  name: "researcher",
  description: "负责对用户问题做更深入的资料整理和归纳。",
  systemPrompt: [
    "你是一个研究型子代理。",
    "当主管代理把任务交给你时，先拆解问题，再给出简洁、可复用的结论。",
    "如果没有外部工具，就明确说明结论基于模型已有知识。",
  ].join("\n"),
};

export function createProjectAgent() {
  return createDeepAgent({
    model: DEFAULT_MODEL,
    systemPrompt: [
      "你是当前项目的 Deep Agent 示例。",
      "遇到多步骤任务时先规划，再执行。",
      "你有一个 internet_search 工具可用于联网检索最新资料。",
      "适合把需要深入整理的任务委托给 researcher 子代理。",
      "回答默认使用中文，除非用户明确要求其他语言。",
    ].join("\n"),
    tools: [internetSearchTool],
    subagents: [researcherSubagent],
  });
}
