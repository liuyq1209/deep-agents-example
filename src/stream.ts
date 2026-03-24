import { createProjectAgent } from "./agent.js";
import { formatMessageContent, getUserPrompt } from "./utils.js";

function isSubagentNamespace(namespace: string[]) {
  return namespace.length > 0;
}

async function main() {
  if (!process.env.OPENAI_API_KEY) {
    throw new Error("缺少 OPENAI_API_KEY。请先复制 .env.example 为 .env 并填写密钥。");
  }

  const agent = createProjectAgent();
  const prompt = getUserPrompt(process.argv.slice(2));

  for await (const [namespace, mode, data] of await agent.stream(
    {
      messages: [{ role: "user", content: prompt }],
    },
    {
      streamMode: ["updates", "messages"],
      subgraphs: true,
    },
  )) {
    const source = isSubagentNamespace(namespace) ? "subagent" : "main";

    if (mode === "updates") {
      const stepNames = Object.keys(data as Record<string, unknown>);
      if (stepNames.length > 0) {
        console.log(`[${source}:updates] ${stepNames.join(", ")}`);
      }
      continue;
    }

    if (mode === "messages") {
      const [message] = data as [unknown, unknown];
      const text = formatMessageContent(
        (message as { content?: unknown } | undefined)?.content,
      ).trim();

      if (text) {
        console.log(`[${source}:message] ${text}`);
      }
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
