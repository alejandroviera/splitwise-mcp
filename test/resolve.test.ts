import { describe, it, expect } from "vitest";
import {
  resolvePerson,
  computeShares,
  flattenShares,
  toCents,
  normalizeExpenseDate,
} from "../src/resolve.js";
import type { CurrentUser, Friend, Group } from "../src/types.js";

const me: CurrentUser = {
  id: 1,
  first_name: "Alex",
  last_name: "V",
  default_currency: "USD",
};
const friends: Friend[] = [
  { id: 2, first_name: "Ana", last_name: "Lopez" },
  { id: 3, first_name: "Ana", last_name: "Smith" },
  { id: 4, first_name: "Bob", last_name: "Jones" },
];
const group: Group = {
  id: 10,
  name: "Trip",
  members: [
    { id: 1, first_name: "Alex", last_name: "V" },
    { id: 2, first_name: "Ana", last_name: "Lopez" },
    { id: 5, first_name: "Carlos", last_name: "Diaz" },
  ],
};

describe("resolvePerson", () => {
  it('resolves "me" to the current user', () => {
    expect(resolvePerson("me", { currentUser: me, group: null, friends }).id).toBe(1);
  });

  it("prefers group members over friends and avoids ambiguity within the group", () => {
    // "Ana" is ambiguous among friends (2 and 3) but unique within the group (2).
    expect(resolvePerson("Ana", { currentUser: me, group, friends }).id).toBe(2);
  });

  it("fails ambiguously when no group scopes the match", () => {
    expect(() =>
      resolvePerson("Ana", { currentUser: me, group: null, friends }),
    ).toThrow(/ambiguous/i);
  });

  it("matches by full name", () => {
    expect(
      resolvePerson("Ana Smith", { currentUser: me, group: null, friends }).id,
    ).toBe(3);
  });

  it("throws when nobody matches", () => {
    expect(() =>
      resolvePerson("Zelda", { currentUser: me, group: null, friends }),
    ).toThrow(/No your friends match/i);
  });
});

describe("computeShares", () => {
  const resolve = (n: string) =>
    resolvePerson(n, { currentUser: me, group, friends }).id;

  it("splits equally and gives the rounding remainder to the payer", () => {
    const shares = computeShares({
      costCents: toCents(10), // $10 / 3 -> 3.33 each, remainder 1c to payer
      split: { mode: "equal", among: ["me", "Ana", "Carlos"] },
      payers: undefined,
      currentUserId: me.id,
      resolve,
    });
    const byId = Object.fromEntries(shares.map((s) => [s.user_id, s]));
    expect(byId[1].owed_share).toBe("3.34"); // payer absorbs the extra cent
    expect(byId[2].owed_share).toBe("3.33");
    expect(byId[5].owed_share).toBe("3.33");
    expect(byId[1].paid_share).toBe("10.00");
    const owed = shares.reduce((s, x) => s + toCents(x.owed_share), 0);
    expect(owed).toBe(toCents(10));
  });

  it("accepts exact amounts and validates the sum", () => {
    const ok = computeShares({
      costCents: toCents(20),
      split: {
        mode: "exact",
        shares: [
          { person: "me", amount: 12 },
          { person: "Ana", amount: 8 },
        ],
      },
      payers: undefined,
      currentUserId: me.id,
      resolve,
    });
    expect(ok.find((s) => s.user_id === 2)!.owed_share).toBe("8.00");

    expect(() =>
      computeShares({
        costCents: toCents(20),
        split: { mode: "exact", shares: [{ person: "me", amount: 19 }] },
        payers: undefined,
        currentUserId: me.id,
        resolve,
      }),
    ).toThrow(/sum/i);
  });

  it("supports percentage splits", () => {
    const shares = computeShares({
      costCents: toCents(100),
      split: {
        mode: "percentage",
        shares: [
          { person: "me", percent: 25 },
          { person: "Ana", percent: 75 },
        ],
      },
      payers: undefined,
      currentUserId: me.id,
      resolve,
    });
    const byId = Object.fromEntries(shares.map((s) => [s.user_id, s]));
    expect(byId[1].owed_share).toBe("25.00");
    expect(byId[2].owed_share).toBe("75.00");
  });

  it("rejects percentages that do not sum to 100", () => {
    expect(() =>
      computeShares({
        costCents: toCents(50),
        split: { mode: "percentage", shares: [{ person: "me", percent: 60 }] },
        payers: undefined,
        currentUserId: me.id,
        resolve,
      }),
    ).toThrow(/must total 100/i);
  });

  it("supports weighted shares and multiple payers", () => {
    const shares = computeShares({
      costCents: toCents(30),
      split: {
        mode: "shares",
        shares: [
          { person: "me", weight: 1 },
          { person: "Ana", weight: 2 },
        ],
      },
      payers: [
        { person: "me", amount: 20 },
        { person: "Ana", amount: 10 },
      ],
      currentUserId: me.id,
      resolve,
    });
    const byId = Object.fromEntries(shares.map((s) => [s.user_id, s]));
    expect(byId[1].owed_share).toBe("10.00");
    expect(byId[2].owed_share).toBe("20.00");
    expect(byId[1].paid_share).toBe("20.00");
    expect(byId[2].paid_share).toBe("10.00");
  });

  it("rejects payer totals that do not equal the cost", () => {
    expect(() =>
      computeShares({
        costCents: toCents(30),
        split: { mode: "equal", among: ["me", "Ana"] },
        payers: [{ person: "me", amount: 25 }],
        currentUserId: me.id,
        resolve,
      }),
    ).toThrow(/Payments sum/i);
  });
});

describe("flattenShares", () => {
  it("produces Splitwise users__{i}__ keys", () => {
    const body = flattenShares([
      { user_id: 1, paid_share: "10.00", owed_share: "5.00" },
      { user_id: 2, paid_share: "0.00", owed_share: "5.00" },
    ]);
    expect(body).toEqual({
      users__0__user_id: "1",
      users__0__paid_share: "10.00",
      users__0__owed_share: "5.00",
      users__1__user_id: "2",
      users__1__paid_share: "0.00",
      users__1__owed_share: "5.00",
    });
  });
});

describe("normalizeExpenseDate", () => {
  it("pins a bare date to noon UTC (stays on that calendar day everywhere)", () => {
    expect(normalizeExpenseDate("2026-05-10")).toBe("2026-05-10T12:00:00Z");
    expect(normalizeExpenseDate("  2026-05-10  ")).toBe("2026-05-10T12:00:00Z");
  });

  it("passes a full ISO date-time through unchanged", () => {
    expect(normalizeExpenseDate("2026-05-10T08:30:00Z")).toBe("2026-05-10T08:30:00Z");
  });

  it("defaults undefined to the current instant", () => {
    const out = normalizeExpenseDate(undefined);
    expect(Number.isNaN(Date.parse(out))).toBe(false);
  });
});
