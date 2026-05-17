import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { SplitwiseClient } from "../client.js";
import type { ReferenceCache } from "../cache.js";

export interface ToolContext {
  client: SplitwiseClient;
  cache: ReferenceCache;
}

export type ToolModule = (server: McpServer, ctx: ToolContext) => void;

export function jsonResult(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}

export function errorResult(message: string) {
  return {
    isError: true as const,
    content: [{ type: "text" as const, text: message }],
  };
}
