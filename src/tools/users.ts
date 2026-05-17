import { z } from "zod";
import { jsonResult, type ToolModule } from "./common.js";

export const registerUserTools: ToolModule = (server, ctx) => {
  server.registerTool(
    "get_current_user",
    {
      description: "Get information about the authenticated Splitwise user.",
      inputSchema: {},
    },
    async () => jsonResult(await ctx.client.get("/get_current_user")),
  );

  server.registerTool(
    "get_user",
    {
      description: "Get information about another user by id.",
      inputSchema: { id: z.number().int().describe("User id") },
    },
    async ({ id }) => jsonResult(await ctx.client.get(`/get_user/${id}`)),
  );

  server.registerTool(
    "update_user",
    {
      description: "Update a user's profile fields.",
      inputSchema: {
        id: z.number().int().describe("User id to update"),
        first_name: z.string().optional(),
        last_name: z.string().optional(),
        email: z.string().optional(),
        locale: z.string().optional(),
        default_currency: z.string().optional(),
      },
    },
    async ({ id, ...body }) => {
      const result = await ctx.client.post(`/update_user/${id}`, body);
      ctx.cache.clear();
      return jsonResult(result);
    },
  );
};
