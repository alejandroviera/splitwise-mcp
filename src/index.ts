#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { SplitwiseClient } from "./client.js";
import { ReferenceCache } from "./cache.js";
import type { ToolContext } from "./tools/common.js";
import { registerUserTools } from "./tools/users.js";
import { registerGroupTools } from "./tools/groups.js";
import { registerFriendTools } from "./tools/friends.js";
import { registerExpenseTools } from "./tools/expenses.js";
import { registerCommentTools } from "./tools/comments.js";
import { registerNotificationTools } from "./tools/notifications.js";
import { registerOtherTools } from "./tools/other.js";

async function main(): Promise<void> {
  const apiKey = process.env.SPLITWISE_API_KEY ?? "";
  const client = new SplitwiseClient(apiKey);
  const cache = new ReferenceCache(client);
  const ctx: ToolContext = { client, cache };

  const server = new McpServer({ name: "splitwise-mcp", version: "0.1.0" });

  registerUserTools(server, ctx);
  registerGroupTools(server, ctx);
  registerFriendTools(server, ctx);
  registerExpenseTools(server, ctx);
  registerCommentTools(server, ctx);
  registerNotificationTools(server, ctx);
  registerOtherTools(server, ctx);

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("[splitwise-mcp] fatal:", err instanceof Error ? err.message : err);
  process.exit(1);
});
