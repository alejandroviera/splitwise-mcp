import { jsonResult, type ToolModule } from "./common.js";

export const registerOtherTools: ToolModule = (server, ctx) => {
  server.registerTool(
    "get_currencies",
    { description: "List all currencies supported by Splitwise.", inputSchema: {} },
    async () => jsonResult(await ctx.client.get("/get_currencies")),
  );

  server.registerTool(
    "get_categories",
    {
      description:
        "List expense categories. Use a subcategory id when creating expenses.",
      inputSchema: {},
    },
    async () => jsonResult(await ctx.client.get("/get_categories")),
  );
};
