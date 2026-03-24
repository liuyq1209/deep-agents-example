type MessageContentPart =
  | string
  | {
      text?: string;
      type?: string;
      [key: string]: unknown;
    };

export function getUserPrompt(argv: string[]) {
  const prompt = argv.join(" ").trim();
  if (prompt) {
    return prompt;
  }

  return "请介绍一下 LangChain deep agents 的核心能力，并给一个适合本项目的使用场景。";
}

export function formatMessageContent(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }

  if (Array.isArray(content)) {
    return content
      .map((part) => formatMessageContent(part))
      .filter(Boolean)
      .join("\n");
  }

  if (content && typeof content === "object") {
    const part = content as MessageContentPart;
    if (typeof part.text === "string") {
      return part.text;
    }
    return JSON.stringify(content, null, 2);
  }

  return String(content ?? "");
}
