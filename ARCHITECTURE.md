# Architecture

## The one idea

Every way of ordering (the website's buttons, an external AI assistant, Genie) ends up in the same
**service layer**, which owns all business rules. Nothing outside it decides whether an order is allowed.

```
REST routes ─┐
MCP tools ───┼──► services ──► PostgreSQL
Genie ───────┘  (Genie reaches services only through the MCP tools)
```

## System diagram

```mermaid
flowchart LR
  B[Browser: Next.js on Vercel] -->|REST and SSE| API[Express backend on Render]
  X[External MCP client] -->|/mcp, bearer token| API
  API --> G[Genie agent]
  G -->|MCP tools| M[MCP server]
  G --> L[Gemini]
  G --> W[Open-Meteo weather]
  API --> S[Services: catalog, cart, orders, guardrails]
  M --> S
  S --> DB[(PostgreSQL on Neon)]
```

## Data model

```mermaid
erDiagram
  users ||--o| carts : has
  users ||--o{ addresses : saves
  users ||--o{ api_tokens : owns
  users ||--o{ orders : places
  users ||--o{ confirmations : previews
  users ||--o{ genie_conversations : chats
  restaurants ||--o{ dishes : serves
  restaurants ||--o{ orders : receives
  carts ||--o{ cart_items : contains
  carts ||--o{ confirmations : "previewed as"
  dishes ||--o{ cart_items : "added as"
  confirmations ||--o| orders : "becomes at most one"
  orders ||--o{ order_items : contains
```

## Components

**Services (`backend/src`)**

| Module | Responsibility |
|---|---|
| `guardrails/` | `checkDish(restrictions, dish)`: the only place diet and allergen rules exist. Pure and exhaustively tested against all 3,000 dishes. |
| `catalog/` | Search, menus, ETA (`prep + ceil(distance/20 km/h × 60)`), delivery point (saved coordinates or the city's centre). |
| `cart/` | `evaluateCart` re-reads the cart and re-applies *every* rule: open, available, in range, diet, allergens, pricing. It runs on view, preview and place. |
| `orders/` | Preview and confirmation, placement, lifecycle, simulator, live stream. |
| `mcp/` | Eight tools with typed input and output schemas; stateless Streamable HTTP; one server per request bound to the token's user. |
| `genie/` | The agent loop, Gemini adapter, confirmation gate, system prompt, persisted history. |

## Confirmation design

`preview_order` stores a row `{id, user, cart, fingerprint, expires_at, used_at, invalidated_at}`. The
fingerprint is a SHA-256 of restaurant, each dish with quantity and price, every fee and the total.

`place_order` runs in one transaction:
1. lock the user's cart row (`SELECT … FOR UPDATE`), so concurrent edits and placements queue up;
2. claim the confirmation with a single conditional `UPDATE … WHERE id, user, unused, not invalidated, not expired`;
3. re-evaluate the cart and compare its fingerprint with the stored one;
4. check required approvals;
5. insert the order (the `orders.confirmation_id` column is `UNIQUE`, a last line of defence against duplicates).

Any error rolls everything back, so a refused attempt never burns the confirmation. Any cart edit
invalidates unused confirmations, and a new preview replaces the old one. Another user's confirmation looks
exactly like one that does not exist.

## Approvals

`required_approvals` is computed from the total, fees included: `over_budget` above the profile budget and
`high_value` above ₹2,000. `place_order` refuses with `APPROVAL_REQUIRED` unless the matching flag is true.

## Genie

```
browser ──POST /api/genie/chat──► load history (DB) ──► agent loop
                                                         │ model.generate(history, tools)
                                                         │   text ──► streamed to the browser (SSE)
                                                         │   tool call ──► gate ──► MCP client ──► /mcp
                                                         └── result back to the model, repeat
```

- **History is server-side** (`genie_conversations`), so the browser cannot forge what the agent "remembers". A turn is saved only if it finished, so history never contains a half-done tool exchange.
- **The confirmation gate** (`genie/gate.ts`) sits between the model and `place_order`. It allows the call only when a preview exists, the user has seen it (a later turn), and the user's latest message is a plain yes. For orders needing approval it requires a *second*, later yes and sets the approval flags itself, ignoring what the model passes. `cancel_order` is allowed only if the user asked to cancel. The backend's confirmation still applies underneath.
- **Prompt injection:** restaurant descriptions are never sent through MCP, tool output is structured data, the prompt says tool text is data, and the backend enforces every rule regardless. Even a model that fully obeys injected text cannot skip confirmation, ignore an allergy or change the address (no tool can).
- **Provider-neutral:** `ModelClient` is a tiny interface; `GeminiModel` implements it, and `withRetry` adds retries for rate limits. Gemini's thought signatures are kept and replayed.

## Order simulator

Status is a function of elapsed time since `placed_at` (accepted at 1 simulated minute, preparing at 2, out for
delivery when the food is ready, delivered at the ETA). It is applied lazily whenever an order is read and by a
background ticker, always along valid transitions and under a row lock, so it cannot race a cancellation.
`SIM_SECONDS_PER_MINUTE` sets the speed.

## Key decisions and trade-offs

| Decision | Why | Cost |
|---|---|---|
| Stateless MCP (new server per request) | No sessions to hijack or leak; scales horizontally | Re-registers tools each request |
| Tool results use `isError: true` for refusals | The MCP-recommended way; clients and graders see failure uniformly | Models must read the error code |
| `add_to_cart` has `mode: set` | The task allows exactly 8 tools, and "make it two" / "remove it" need set and delete | One tool does three jobs |
| Fees and tax inside the total everywhere | "Under ₹300" means the final bill | Cheaper dishes sometimes needed |
| Restaurant descriptions only on web endpoints | The agent never needs them and they carry injections | The agent cannot summarise them |
| Drizzle instead of Prisma | Runs everywhere with no engine download | Less common in tutorials |
