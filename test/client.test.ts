import { describe, it, expect, vi } from "vitest";
import { SplitwiseClient, SplitwiseError } from "../src/client.js";

function mockFetch(status: number, body: unknown, capture?: (req: RequestInit) => void) {
  return vi.fn(async (_url: string, init: RequestInit) => {
    capture?.(init);
    return {
      ok: status >= 200 && status < 300,
      status,
      text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
    } as Response;
  }) as unknown as typeof fetch;
}

describe("SplitwiseClient", () => {
  it("throws when no API key is provided", () => {
    expect(() => new SplitwiseClient("")).toThrow(SplitwiseError);
  });

  it("sends the Bearer auth header", async () => {
    let seen: RequestInit | undefined;
    const client = new SplitwiseClient(
      "secret",
      mockFetch(200, { user: { id: 1 } }, (i) => (seen = i)),
    );
    await client.get("/get_current_user");
    expect((seen!.headers as Record<string, string>).Authorization).toBe(
      "Bearer secret",
    );
  });

  it("maps 401 to a clear error", async () => {
    const client = new SplitwiseClient("bad", mockFetch(401, { error: "nope" }));
    await expect(client.get("/get_current_user")).rejects.toThrow(/Unauthorized/);
  });

  it("treats HTTP 200 with non-empty errors as a failure", async () => {
    const client = new SplitwiseClient(
      "k",
      mockFetch(200, { expenses: [], errors: { base: ["bad param"] } }),
    );
    await expect(client.post("/create_expense", {})).rejects.toThrow(/bad param/);
  });

  it("treats success:false as a failure", async () => {
    const client = new SplitwiseClient("k", mockFetch(200, { success: false }));
    await expect(client.post("/delete_expense/1")).rejects.toThrow(/failed/i);
  });

  it("passes through a successful payload", async () => {
    const client = new SplitwiseClient(
      "k",
      mockFetch(200, { expenses: [{ id: 7 }], errors: {} }),
    );
    expect(await client.post("/create_expense", {})).toEqual({
      expenses: [{ id: 7 }],
      errors: {},
    });
  });

  it("errors on non-JSON responses", async () => {
    const client = new SplitwiseClient("k", mockFetch(200, "<html>oops</html>"));
    await expect(client.get("/x")).rejects.toThrow(/non-JSON/);
  });
});
