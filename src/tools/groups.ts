import { z } from "zod";
import { jsonResult, type ToolModule } from "./common.js";

export const registerGroupTools: ToolModule = (server, ctx) => {
  server.registerTool(
    "get_groups",
    {
      description: "List the current user's groups. Non-group expenses live in group id 0.",
      inputSchema: {},
    },
    async () => jsonResult(await ctx.client.get("/get_groups")),
  );

  server.registerTool(
    "get_group",
    {
      description: "Get information about a group by id.",
      inputSchema: { id: z.number().int().describe("Group id") },
    },
    async ({ id }) => jsonResult(await ctx.client.get(`/get_group/${id}`)),
  );

  server.registerTool(
    "create_group",
    {
      description:
        "Create a group. The current user is added automatically. " +
        "Add other members via the `members` array (id, or email + names).",
      inputSchema: {
        name: z.string(),
        group_type: z
          .enum(["home", "trip", "couple", "other", "apartment", "house"])
          .optional(),
        simplify_by_default: z.boolean().optional(),
        members: z
          .array(
            z.object({
              user_id: z.number().int().optional(),
              first_name: z.string().optional(),
              last_name: z.string().optional(),
              email: z.string().optional(),
            }),
          )
          .optional(),
      },
    },
    async ({ name, group_type, simplify_by_default, members }) => {
      const body: Record<string, unknown> = { name };
      if (group_type) body.group_type = group_type;
      if (simplify_by_default !== undefined) body.simplify_by_default = simplify_by_default;
      (members ?? []).forEach((m, i) => {
        if (m.user_id !== undefined) body[`users__${i}__user_id`] = m.user_id;
        if (m.first_name !== undefined) body[`users__${i}__first_name`] = m.first_name;
        if (m.last_name !== undefined) body[`users__${i}__last_name`] = m.last_name;
        if (m.email !== undefined) body[`users__${i}__email`] = m.email;
      });
      const result = await ctx.client.post("/create_group", body);
      ctx.cache.clear();
      return jsonResult(result);
    },
  );

  server.registerTool(
    "add_user_to_group",
    {
      description:
        "Add a user to a group, either by existing user_id or by first_name + last_name + email.",
      inputSchema: {
        group_id: z.number().int(),
        user_id: z.number().int().optional(),
        first_name: z.string().optional(),
        last_name: z.string().optional(),
        email: z.string().optional(),
      },
    },
    async (args) => {
      const result = await ctx.client.post("/add_user_to_group", args);
      ctx.cache.clear();
      return jsonResult(result);
    },
  );
};
