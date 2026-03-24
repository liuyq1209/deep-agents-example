import { createProjectAgent } from "./agent.js";
import { formatMessageContent, getUserPrompt } from "./utils.js";

async function main() {
  if (!process.env.OPENAI_API_KEY) {
    throw new Error("缺少 OPENAI_API_KEY。请先复制 .env.example 为 .env 并填写密钥。");
  }

  const agent = createProjectAgent();
  const prompt = getUserPrompt(process.argv.slice(2));
  const result = await agent.invoke({
    messages: [{ role: "user", content: prompt }],
  });

  const lastMessage = result.messages[result.messages.length - 1];
  console.log(formatMessageContent(lastMessage?.content));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
