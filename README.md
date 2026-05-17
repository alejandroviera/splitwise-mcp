# splitwise-mcp

An MCP server that wraps the [Splitwise API](https://dev.splitwise.com/) so an
agent can quickly register expenses (who paid, when, how to split) and manage
groups, friends, comments and notifications.

## Authentication

This server uses a **personal API key** (a static Bearer token for your own
account). You do **not** need the OAuth consumer key/secret.

1. Go to https://secure.splitwise.com/apps and open (or register) an app.
2. On the app's details page, **generate an API key**.
3. Provide it to the server via the `SPLITWISE_API_KEY` environment variable.

## Setup

```bash
npm install
npm run build
```

## MCP configuration

```json
{
  "mcpServers": {
    "splitwise": {
      "command": "node",
      "args": ["/absolute/path/to/splitwise-mcp/dist/index.js"],
      "env": { "SPLITWISE_API_KEY": "your-personal-api-key" }
    }
  }
}
```

## The `create_expense` tool

Identify people by name; `"me"` is you. Provide a group by name or numeric id,
or omit it for a non-group expense. The payer defaults to you paying the full
cost; rounding remainders for equal/percentage/share splits go to the payer.

In every mode you must list **all** participants who owe a portion (including
yourself if you owe any) — there is no implicit "the rest goes to the other
person". Split modes:

- **equal** — divide evenly among the listed people:
  `{ "mode": "equal", "among": ["me", "Ana"] }`
- **exact** — explicit amounts each person owes; must sum to `cost`:
  `{ "mode": "exact", "shares": [{ "person": "Ana", "amount": 12.50 }] }`
  (with `cost: 12.50`: Ana owes the full amount, you owe nothing)
- **percentage** — percentages each person owes; must total 100:
  `{ "mode": "percentage", "shares": [{ "person": "me", "percent": 60 }, { "person": "Ana", "percent": 40 }] }`
- **shares** — relative weights (e.g. 1:2 → one-third / two-thirds):
  `{ "mode": "shares", "shares": [{ "person": "me", "weight": 1 }, { "person": "Ana", "weight": 2 }] }`

Example: *"Dinner, $30, split equally between me and Ana in the Trip group"* →

```json
{
  "description": "Dinner",
  "cost": 30,
  "group": "Trip",
  "split": { "mode": "equal", "among": ["me", "Ana"] }
}
```

## Settling a debt

To record a payment that settles up a balance (one person paying another
back), use `record_payment` — not `create_expense`. It sets Splitwise's
`payment` flag and builds the shares for you.

Example: *"I paid Ana back $50"* →

```json
{ "from": "me", "to": "Ana", "amount": 50 }
```

`from` is whoever handed over the money (the debtor), `to` is whoever received
it (the creditor). Add `group` for a payment inside a group, otherwise it's a
direct friend payment.

## Tools

- **users:** `get_current_user`, `get_user`, `update_user`
- **groups:** `get_groups`, `get_group`, `create_group`, `add_user_to_group`
- **friends:** `get_friends`, `get_friend`, `create_friend`, `create_friends`
- **expenses:** `get_expense`, `get_expenses`, `create_expense`,
  `record_payment`, `update_expense`, `delete_expense` (requires
  `confirm: true`), `undelete_expense`
- **comments:** `get_comments`, `create_comment`
- **notifications:** `get_notifications`
- **other:** `get_currencies`, `get_categories`

Destructive group/friend/comment deletions are intentionally not exposed; only
`delete_expense` is, and it requires explicit confirmation.

## Tests

```bash
npm test
```

The suite mocks the HTTP layer. Before relying on the server, run a manual
smoke test against your real account: `get_current_user`, `get_groups`, then
`create_expense` for a small test expense and `delete_expense` (confirm) to
clean it up.
