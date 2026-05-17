import { z } from "zod";
import { jsonResult, type ToolModule } from "./common.js";

export const registerCommentTools: ToolModule = (server, ctx) => {
  server.registerTool(
    "get_comments",
    {
      description: "Get comments on an expense.",
      inputSchema: { expense_id: z.number().int() },
    },
    async ({ expense_id }) =>
      jsonResult(await ctx.client.get("/get_comments", { expense_id })),
  );

  server.registerTool(
    "create_comment",
    {
      description: "Add a comment to an expense.",
      inputSchema: {
        expense_id: z.number().int(),
        content: z.string(),
      },
    },
    async (args) => jsonResult(await ctx.client.post("/create_comment", args)),
  );
};
