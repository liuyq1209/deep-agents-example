import { TavilySearch } from "@langchain/tavily";
import { tool } from "langchain";
import { z } from "zod";

export const internetSearchTool = tool(
  async ({
    query,
    maxResults = 5,
    topic = "general",
    includeRawContent = false,
  }: {
    query: string;
    maxResults?: number;
    topic?: "general" | "news";
    includeRawContent?: boolean;
  }) => {
    if (!process.env.TAVILY_API_KEY) {
      throw new Error("缺少 TAVILY_API_KEY，无法使用 internet_search 工具。");
    }

    const tavilySearch = new TavilySearch({
      tavilyApiKey: process.env.TAVILY_API_KEY,
      maxResults,
      topic,
      includeRawContent,
    });

    return tavilySearch._call({ query });
  },
  {
    name: "internet_search",
    description: "联网搜索最新资料，适合事实核验、背景调研和新闻信息查询。",
    schema: z.object({
      query: z.string().describe("搜索关键词"),
      maxResults: z.number().int().positive().max(10).default(5),
      topic: z.enum(["general", "news"]).default("general"),
      includeRawContent: z.boolean().default(false),
    }),
  },
);
