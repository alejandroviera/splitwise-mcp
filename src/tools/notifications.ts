import { z } from "zod";
import { jsonResult, type ToolModule } from "./common.js";

export const registerNotificationTools: ToolModule = (server, ctx) => {
  server.registerTool(
    "get_notifications",
    {
      description: "Get recent account activity, most recent first.",
      inputSchema: {
        updated_after: z.string().optional(),
        limit: z.number().int().optional(),
      },
    },
    async (args) => jsonResult(await ctx.client.get("/get_notifications", args)),
  );
};
