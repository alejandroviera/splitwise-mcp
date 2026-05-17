import { SplitwiseError } from "./client.js";
import type {
  ComputedShare,
  CurrentUser,
  Friend,
  Group,
  GroupMember,
  ResolvedPerson,
  SplitwiseUser,
} from "./types.js";

function label(u: SplitwiseUser): string {
  return `${u.first_name}${u.last_name ? " " + u.last_name : ""} (${u.id})`;
}

function matches(u: SplitwiseUser, name: string): boolean {
  const n = name.trim().toLowerCase();
  const full = `${u.first_name} ${u.last_name ?? ""}`.trim().toLowerCase();
  return u.first_name.toLowerCase() === n || full === n;
}

/**
 * Resolves a person name to a user id. `"me"` -> current user. Otherwise
 * matches group members first (when a group is in play), then friends.
 * Throws with the candidate list on 0 or >1 matches.
 */
export function resolvePerson(
  name: string,
  ctx: { currentUser: CurrentUser; group: Group | null; friends: Friend[] },
): ResolvedPerson {
  const trimmed = name.trim();
  if (trimmed.toLowerCase() === "me" || trimmed.toLowerCase() === "self") {
    return { id: ctx.currentUser.id, label: label(ctx.currentUser) };
  }

  const pools: { who: SplitwiseUser; scope: string }[] = [];
  if (ctx.group) {
    for (const m of ctx.group.members as GroupMember[]) {
      pools.push({ who: m, scope: "group" });
    }
  } else {
    pools.push({ who: ctx.currentUser, scope: "self" });
    for (const f of ctx.friends) pools.push({ who: f, scope: "friends" });
  }

  // Prefer group members; only when there is no group do friends apply.
  const hits = pools.filter((p) => matches(p.who, trimmed));
  // De-duplicate by id (a friend may also appear as the current user, etc.).
  const byId = new Map<number, SplitwiseUser>();
  for (const h of hits) byId.set(h.who.id, h.who);
  const unique = [...byId.values()];

  if (unique.length === 0) {
    const scope = ctx.group ? `group "${ctx.group.name}"` : "your friends";
    throw new SplitwiseError(
      `No ${scope} match "${name}". Use a numeric user id or a more specific name.`,
    );
  }
  if (unique.length > 1) {
    throw new SplitwiseError(
      `"${name}" is ambiguous — candidates: ${unique.map(label).join(", ")}. ` +
        `Use a fuller name or a numeric user id.`,
    );
  }
  return { id: unique[0].id, label: label(unique[0]) };
}

// ---------- money helpers (work in integer cents) ----------

export function toCents(amount: number | string): number {
  const n = typeof amount === "string" ? Number(amount) : amount;
  if (!Number.isFinite(n)) {
    throw new SplitwiseError(`Invalid amount: ${amount}`);
  }
  return Math.round(n * 100);
}

function centsToStr(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

export type Split =
  | { mode: "equal"; among: string[] }
  | { mode: "exact"; shares: { person: string; amount: number }[] }
  | { mode: "percentage"; shares: { person: string; percent: number }[] }
  | { mode: "shares"; shares: { person: string; weight: number }[] };

export interface Payer {
  person: string;
  amount: number;
}

/**
 * Splitwise treats a bare `YYYY-MM-DD` as midnight UTC, which renders as the
 * PREVIOUS day for accounts in negative-UTC-offset timezones. Pinning a
 * date-only value to noon UTC keeps the calendar day stable for every real
 * timezone (offsets stay within +/-14h). Full date-times pass through
 * unchanged; an undefined input becomes the current instant.
 */
export function normalizeExpenseDate(date: string | undefined): string {
  if (date === undefined) return new Date().toISOString();
  const trimmed = date.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${trimmed}T12:00:00Z`;
  }
  return trimmed;
}

/**
 * Splits `totalCents` across `ids` proportionally to `weights`, flooring each
 * to whole cents and assigning all leftover cents to `remainderId`.
 */
function proportional(
  totalCents: number,
  entries: { id: number; weight: number }[],
  remainderId: number,
): Map<number, number> {
  const sumW = entries.reduce((s, e) => s + e.weight, 0);
  if (sumW <= 0) throw new SplitwiseError("Split weights/percentages must sum to a positive value.");
  const out = new Map<number, number>();
  let assigned = 0;
  for (const e of entries) {
    const c = Math.floor((totalCents * e.weight) / sumW);
    out.set(e.id, (out.get(e.id) ?? 0) + c);
    assigned += c;
  }
  const remainder = totalCents - assigned;
  out.set(remainderId, (out.get(remainderId) ?? 0) + remainder);
  return out;
}

/**
 * Produces the per-user paid/owed shares (as 2-dp strings) for create/update.
 * `resolve` maps a person name to a user id (already group/friend aware).
 * The first payer (default: current user) absorbs rounding remainders.
 */
export function computeShares(opts: {
  costCents: number;
  split: Split;
  payers: Payer[] | undefined;
  currentUserId: number;
  resolve: (name: string) => number;
}): ComputedShare[] {
  const { costCents, split, currentUserId, resolve } = opts;

  const payers: Payer[] =
    opts.payers && opts.payers.length > 0
      ? opts.payers
      : [{ person: "me", amount: costCents / 100 }];

  const paid = new Map<number, number>();
  let paidTotal = 0;
  for (const p of payers) {
    const id = resolve(p.person);
    const c = toCents(p.amount);
    paid.set(id, (paid.get(id) ?? 0) + c);
    paidTotal += c;
  }
  if (paidTotal !== costCents) {
    throw new SplitwiseError(
      `Payments sum to ${centsToStr(paidTotal)} but cost is ${centsToStr(costCents)}.`,
    );
  }
  const remainderId = resolve(payers[0].person);

  const owed = new Map<number, number>();
  if (split.mode === "exact") {
    let sum = 0;
    for (const s of split.shares) {
      const id = resolve(s.person);
      const c = toCents(s.amount);
      owed.set(id, (owed.get(id) ?? 0) + c);
      sum += c;
    }
    if (sum !== costCents) {
      throw new SplitwiseError(
        `Owed amounts sum to ${centsToStr(sum)} but cost is ${centsToStr(costCents)}.`,
      );
    }
  } else if (split.mode === "equal") {
    const entries = split.among.map((person) => ({ id: resolve(person), weight: 1 }));
    for (const [id, c] of proportional(costCents, entries, remainderId)) owed.set(id, c);
  } else if (split.mode === "percentage") {
    const pctSum = split.shares.reduce((s, x) => s + x.percent, 0);
    if (Math.abs(pctSum - 100) > 1e-9) {
      throw new SplitwiseError(
        `Percentages sum to ${pctSum} but must total 100. ` +
          `List every participant (including yourself) so the split adds up.`,
      );
    }
    const entries = split.shares.map((s) => ({ id: resolve(s.person), weight: s.percent }));
    for (const [id, c] of proportional(costCents, entries, remainderId)) owed.set(id, c);
  } else {
    const entries = split.shares.map((s) => ({ id: resolve(s.person), weight: s.weight }));
    for (const [id, c] of proportional(costCents, entries, remainderId)) owed.set(id, c);
  }

  const ids = new Set<number>([...paid.keys(), ...owed.keys()]);
  const shares: ComputedShare[] = [];
  for (const id of ids) {
    shares.push({
      user_id: id,
      paid_share: centsToStr(paid.get(id) ?? 0),
      owed_share: centsToStr(owed.get(id) ?? 0),
    });
  }
  return shares;
}

/** Flattens shares into Splitwise's `users__{i}__{prop}` request body. */
export function flattenShares(shares: ComputedShare[]): Record<string, string> {
  const body: Record<string, string> = {};
  shares.forEach((s, i) => {
    body[`users__${i}__user_id`] = String(s.user_id);
    body[`users__${i}__paid_share`] = s.paid_share;
    body[`users__${i}__owed_share`] = s.owed_share;
  });
  return body;
}
