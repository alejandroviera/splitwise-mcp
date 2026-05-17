import { z } from "zod";
import { jsonResult, type ToolModule } from "./common.js";

export const registerFriendTools: ToolModule = (server, ctx) => {
  server.registerTool(
    "get_friends",
    { description: "List the current user's friends.", inputSchema: {} },
    async () => jsonResult(await ctx.client.get("/get_friends")),
  );

  server.registerTool(
    "get_friend",
    {
      description: "Get details about a friend by their user id.",
      inputSchema: { id: z.number().int().describe("User id of the friend") },
    },
    async ({ id }) => jsonResult(await ctx.client.get(`/get_friend/${id}`)),
  );

  server.registerTool(
    "create_friend",
    {
      description:
        "Add a single friend. If the user does not yet exist, supply user_first_name.",
      inputSchema: {
        user_email: z.string(),
        user_first_name: z.string().optional(),
        user_last_name: z.string().optional(),
      },
    },
    async (args) => {
      const result = await ctx.client.post("/create_friend", args);
      ctx.cache.clear();
      return jsonResult(result);
    },
  );

  server.registerTool(
    "create_friends",
    {
      description: "Add multiple friends at once.",
      inputSchema: {
        friends: z.array(
          z.object({
            email: z.string(),
            first_name: z.string().optional(),
            last_name: z.string().optional(),
          }),
        ),
      },
    },
    async ({ friends }) => {
      const body: Record<string, unknown> = {};
      friends.forEach((f, i) => {
        body[`users__${i}__email`] = f.email;
        if (f.first_name !== undefined) body[`users__${i}__first_name`] = f.first_name;
        if (f.last_name !== undefined) body[`users__${i}__last_name`] = f.last_name;
      });
      const result = await ctx.client.post("/create_friends", body);
      ctx.cache.clear();
      return jsonResult(result);
    },
  );
};
