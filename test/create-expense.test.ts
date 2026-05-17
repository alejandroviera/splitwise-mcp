import { describe, it, expect, vi } from "vitest";
import { registerExpenseTools } from "../src/tools/expenses.js";
import type { ToolContext } from "../src/tools/common.js";

type Handler = (args: any) => Promise<any>;

/** Minimal McpServer stand-in that just records tool handlers. */
function fakeServer() {
  const handlers = new Map<string, Handler>();
  const server = {
    registerTool: (name: string, _meta: unknown, handler: Handler) => {
      handlers.set(name, handler);
    },
  };
  return { server: server as any, handlers };
}

function ctxWith(post: ReturnType<typeof vi.fn>): ToolContext {
  return {
    client: {
      get: vi.fn(),
      post,
    } as any,
    cache: {
      getCurrentUser: async () => ({
        id: 1,
        first_name: "Alex",
        last_name: "V",
        default_currency: "USD",
      }),
      getGroups: async () => [
        {
          id: 10,
          name: "Trip",
          members: [
            { id: 1, first_name: "Alex", last_name: "V" },
            { id: 2, first_name: "Ana", last_name: "Lopez" },
          ],
        },
      ],
      getFriends: async () => [{ id: 2, first_name: "Ana", last_name: "Lopez" }],
      clear: () => {},
    } as any,
  };
}

describe("create_expense tool", () => {
  it("builds an equal-split group expense with sensible defaults", async () => {
    const post = vi.fn(async () => ({ expenses: [{ id: 99 }], errors: {} }));
    const { server, handlers } = fakeServer();
    registerExpenseTools(server, ctxWith(post));

    await handlers.get("create_expense")!({
      description: "Dinner",
      cost: 30,
      group: "Trip",
      split: { mode: "equal", among: ["me", "Ana"] },
    });

    expect(post).toHaveBeenCalledTimes(1);
    const [path, body] = post.mock.calls[0];
    expect(path).toBe("/create_expense");
    expect(body.description).toBe("Dinner");
    expect(body.cost).toBe("30.00");
    expect(body.group_id).toBe(10);
    expect(body.currency_code).toBe("USD");
    expect(typeof body.date).toBe("string");
    // me paid full; equal owed split
    expect(body.users__0__user_id).toBe("1");
    expect(body.users__0__paid_share).toBe("30.00");
    expect(body.users__0__owed_share).toBe("15.00");
    expect(body.users__1__user_id).toBe("2");
    expect(body.users__1__owed_share).toBe("15.00");
  });

  it("creates a non-group expense when group is omitted", async () => {
    const post = vi.fn(async () => ({ expenses: [{ id: 1 }], errors: {} }));
    const { server, handlers } = fakeServer();
    registerExpenseTools(server, ctxWith(post));

    await handlers.get("create_expense")!({
      description: "Coffee",
      cost: 6,
      split: { mode: "exact", shares: [{ person: "Ana", amount: 6 }] },
    });
    const [, body] = post.mock.calls[0];
    expect(body.group_id).toBe(0);
  });

  it("record_payment builds a settle-up with payment=true", async () => {
    const post = vi.fn(async () => ({ expenses: [{ id: 7 }], errors: {} }));
    const { server, handlers } = fakeServer();
    registerExpenseTools(server, ctxWith(post));

    await handlers.get("record_payment")!({
      from: "me",
      to: "Ana",
      amount: 50,
    });

    const [path, body] = post.mock.calls[0];
    expect(path).toBe("/create_expense");
    expect(body.payment).toBe(true);
    expect(body.description).toBe("Payment");
    expect(body.cost).toBe("50.00");
    expect(body.group_id).toBe(0);
    // payer (me) paid the full amount and owes nothing
    expect(body.users__0__user_id).toBe("1");
    expect(body.users__0__paid_share).toBe("50.00");
    expect(body.users__0__owed_share).toBe("0.00");
    // recipient (Ana) owes the full amount, paid nothing
    expect(body.users__1__user_id).toBe("2");
    expect(body.users__1__paid_share).toBe("0.00");
    expect(body.users__1__owed_share).toBe("50.00");
  });

  it("refuses to delete without confirm=true", async () => {
    const post = vi.fn();
    const { server, handlers } = fakeServer();
    registerExpenseTools(server, ctxWith(post));

    const res = await handlers.get("delete_expense")!({ id: 5, confirm: false });
    expect(post).not.toHaveBeenCalled();
    expect(JSON.stringify(res)).toMatch(/Refusing to delete/);
  });

  it("deletes when confirm=true", async () => {
    const post = vi.fn(async () => ({ success: true }));
    const { server, handlers } = fakeServer();
    registerExpenseTools(server, ctxWith(post));

    await handlers.get("delete_expense")!({ id: 5, confirm: true });
    expect(post).toHaveBeenCalledWith("/delete_expense/5");
  });
});
