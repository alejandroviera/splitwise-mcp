import { z } from "zod";
import { jsonResult, type ToolContext, type ToolModule } from "./common.js";
import {
  computeShares,
  flattenShares,
  normalizeExpenseDate,
  resolvePerson,
  toCents,
  type Payer,
  type Split,
} from "../resolve.js";
import type { Group } from "../types.js";

/** Resolves a group argument (numeric id, group name, or omitted) to a Group. */
async function resolveGroupArg(
  ctx: ToolContext,
  groupArg: number | string | undefined,
): Promise<Group | null> {
  if (groupArg === undefined || groupArg === 0 || groupArg === "0") return null;
  const groups = await ctx.cache.getGroups();
  if (typeof groupArg === "number") {
    const found = groups.find((g) => g.id === groupArg);
    if (found) return found;
    const got = await ctx.client.get<{ group: Group }>(`/get_group/${groupArg}`);
    return got.group;
  }
  const name = groupArg.trim().toLowerCase();
  const hits = groups.filter((g) => g.name.trim().toLowerCase() === name);
  if (hits.length === 0)
    throw new Error(
      `No group named "${groupArg}". Known groups: ${groups
        .map((g) => g.name)
        .join(", ")}`,
    );
  if (hits.length > 1)
    throw new Error(
      `Group name "${groupArg}" is ambiguous (ids: ${hits
        .map((g) => g.id)
        .join(", ")}). Use the numeric id.`,
    );
  return hits[0];
}

const personSplit = z
  .discriminatedUnion("mode", [
    z.object({
      mode: z.literal("equal"),
      among: z
        .array(z.string())
        .min(1)
        .describe(
          'First names of everyone sharing the cost; use "me" for the ' +
            "authenticated user. The server divides the cost equally and " +
            "assigns rounding leftovers to the payer — do not compute " +
            "amounts or look up user IDs yourself.",
        ),
    }),
    z.object({
      mode: z.literal("exact"),
      shares: z.array(z.object({ person: z.string(), amount: z.number() })).min(1),
    }),
    z.object({
      mode: z.literal("percentage"),
      shares: z.array(z.object({ person: z.string(), percent: z.number() })).min(1),
    }),
    z.object({
      mode: z.literal("shares"),
      shares: z.array(z.object({ person: z.string(), weight: z.number() })).min(1),
    }),
  ])
  .describe(
    'How the cost is divided. Prefer "equal" when the user says "split ' +
      'equally/evenly" or "in equal parts" — pass the participant names and ' +
      "let the server do the arithmetic.",
  );

export const registerExpenseTools: ToolModule = (server, ctx) => {
  server.registerTool(
    "get_expense",
    {
      description: "Get a single expense by id.",
      inputSchema: { id: z.number().int() },
    },
    async ({ id }) => jsonResult(await ctx.client.get(`/get_expense/${id}`)),
  );

  server.registerTool(
    "get_expenses",
    {
      description: "List the current user's expenses, optionally filtered.",
      inputSchema: {
        group_id: z.number().int().optional(),
        friend_id: z.number().int().optional(),
        dated_after: z.string().optional(),
        dated_before: z.string().optional(),
        updated_after: z.string().optional(),
        updated_before: z.string().optional(),
        limit: z.number().int().optional(),
        offset: z.number().int().optional(),
      },
    },
    async (args) => jsonResult(await ctx.client.get("/get_expenses", args)),
  );

  server.registerTool(
    "create_expense",
    {
      description:
        "Register an expense. Specify who paid (defaults to you paying the " +
        "full cost), the date (defaults to now), and how to split it " +
        "(equal / exact / percentage / shares). Provide a group by name or " +
        "numeric id, or omit it for a non-group expense.\n\n" +
        "IMPORTANT — let this tool do the work, do NOT do it yourself:\n" +
        '- Identify people by plain first name; use the literal string "me" ' +
        "for the authenticated user. Pass names exactly as the user said " +
        "them (any language is fine).\n" +
        "- Do NOT call get_current_user, get_friends or get_group to look up " +
        "numeric user IDs first. This tool resolves names to IDs internally.\n" +
        "- For an equal split, use split mode \"equal\" and list everyone in " +
        "`among` (including \"me\" if you share it). Do NOT pre-compute or " +
        "divide the amount yourself — the server splits the cost and handles " +
        "rounding. Only use \"exact\" when the user gave specific per-person " +
        "amounts.",
      inputSchema: {
        description: z.string(),
        cost: z.number().positive(),
        split: personSplit,
        payers: z
          .array(z.object({ person: z.string(), amount: z.number() }))
          .optional()
          .describe(
            'Who paid and how much, by first name or "me". Omit entirely ' +
              "when you (the authenticated user) paid the whole cost — that " +
              "is the default. Do not look up user IDs.",
          ),
        group: z
          .union([z.number().int(), z.string()])
          .optional()
          .describe("Group id or group name. Omit for a non-group expense."),
        date: z
          .string()
          .optional()
          .describe(
            "Expense date. A bare YYYY-MM-DD is pinned to noon UTC so it " +
              "stays on that calendar day in every timezone. Pass a full " +
              "ISO date-time for an exact instant. Defaults to now.",
          ),
        currency_code: z.string().optional().describe("Defaults to your default currency"),
        category_id: z.number().int().optional(),
        details: z.string().optional().describe('Free-text notes'),
      },
    },
    async (args) => {
      const currentUser = await ctx.cache.getCurrentUser();
      const group = await resolveGroupArg(ctx, args.group);
      const friends = await ctx.cache.getFriends();
      const resolve = (name: string) =>
        resolvePerson(name, { currentUser, group, friends }).id;

      const shares = computeShares({
        costCents: toCents(args.cost),
        split: args.split as Split,
        payers: args.payers as Payer[] | undefined,
        currentUserId: currentUser.id,
        resolve,
      });

      const body: Record<string, unknown> = {
        description: args.description,
        cost: (toCents(args.cost) / 100).toFixed(2),
        group_id: group ? group.id : 0,
        currency_code: args.currency_code ?? currentUser.default_currency,
        date: normalizeExpenseDate(args.date),
        ...flattenShares(shares),
      };
      if (args.category_id !== undefined) body.category_id = args.category_id;
      if (args.details !== undefined) body.details = args.details;

      return jsonResult(await ctx.client.post("/create_expense", body));
    },
  );

  server.registerTool(
    "record_payment",
    {
      description:
        "Record a payment that settles a debt (a Splitwise 'settle up'). Use " +
        "this when one person pays another back — NOT for shared expenses " +
        "(use create_expense for those). The payer's balance toward the " +
        "recipient is reduced by `amount`.\n\n" +
        '- Identify people by first name or "me"; do NOT look up user IDs.\n' +
        "- This tool sets payment=true and builds the shares itself; do not " +
        "pre-compute anything.",
      inputSchema: {
        from: z
          .string()
          .describe('Who paid the money (the debtor settling up). Use "me" for you.'),
        to: z
          .string()
          .describe('Who received the money (the creditor). Use "me" for you.'),
        amount: z.number().positive().describe("Amount paid"),
        group: z
          .union([z.number().int(), z.string()])
          .optional()
          .describe(
            "Group id or name to record the payment in. Omit for a " +
              "non-group (direct friend) payment.",
          ),
        date: z
          .string()
          .optional()
          .describe(
            "Payment date. A bare YYYY-MM-DD is pinned to noon UTC so it " +
              "stays on that calendar day in every timezone. Defaults to now.",
          ),
        currency_code: z.string().optional().describe("Defaults to your default currency"),
        description: z.string().optional().describe('Defaults to "Payment"'),
      },
    },
    async (args) => {
      const currentUser = await ctx.cache.getCurrentUser();
      const group = await resolveGroupArg(ctx, args.group);
      const friends = await ctx.cache.getFriends();
      const resolve = (name: string) =>
        resolvePerson(name, { currentUser, group, friends }).id;

      // A settle-up: `from` paid the full amount, `to` owes the full amount.
      const shares = computeShares({
        costCents: toCents(args.amount),
        split: { mode: "exact", shares: [{ person: args.to, amount: args.amount }] },
        payers: [{ person: args.from, amount: args.amount }],
        currentUserId: currentUser.id,
        resolve,
      });

      const body: Record<string, unknown> = {
        payment: true,
        description: args.description ?? "Payment",
        cost: (toCents(args.amount) / 100).toFixed(2),
        group_id: group ? group.id : 0,
        currency_code: args.currency_code ?? currentUser.default_currency,
        date: normalizeExpenseDate(args.date),
        ...flattenShares(shares),
      };

      return jsonResult(await ctx.client.post("/create_expense", body));
    },
  );

  server.registerTool(
    "update_expense",
    {
      description:
        "Update an expense. Only include changed fields. Supplying any share " +
        "overwrites ALL shares for the expense.",
      inputSchema: {
        id: z.number().int(),
        description: z.string().optional(),
        cost: z.number().positive().optional(),
        group_id: z.number().int().optional(),
        currency_code: z.string().optional(),
        category_id: z.number().int().optional(),
        date: z.string().optional(),
        details: z.string().optional(),
        shares: z
          .array(
            z.object({
              user_id: z.number().int(),
              paid_share: z.string(),
              owed_share: z.string(),
            }),
          )
          .optional()
          .describe("Explicit shares; overwrites all existing shares if provided"),
      },
    },
    async ({ id, shares, cost, ...rest }) => {
      const body: Record<string, unknown> = { ...rest };
      if (cost !== undefined) body.cost = (toCents(cost) / 100).toFixed(2);
      (shares ?? []).forEach((s, i) => {
        body[`users__${i}__user_id`] = s.user_id;
        body[`users__${i}__paid_share`] = s.paid_share;
        body[`users__${i}__owed_share`] = s.owed_share;
      });
      return jsonResult(await ctx.client.post(`/update_expense/${id}`, body));
    },
  );

  server.registerTool(
    "delete_expense",
    {
      description:
        "Delete an expense. Destructive: requires confirm=true to proceed.",
      inputSchema: {
        id: z.number().int(),
        confirm: z
          .boolean()
          .describe("Must be true to actually delete the expense"),
      },
    },
    async ({ id, confirm }) => {
      if (confirm !== true) {
        return jsonResult({
          deleted: false,
          message: `Refusing to delete expense ${id}: pass confirm=true to proceed.`,
        });
      }
      return jsonResult(await ctx.client.post(`/delete_expense/${id}`));
    },
  );

  server.registerTool(
    "undelete_expense",
    {
      description: "Restore a previously deleted expense.",
      inputSchema: { id: z.number().int() },
    },
    async ({ id }) => jsonResult(await ctx.client.post(`/undelete_expense/${id}`)),
  );
};
