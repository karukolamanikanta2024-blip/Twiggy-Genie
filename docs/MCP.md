# Connecting to the Twiggy MCP server

Endpoint: `POST /mcp` (MCP Streamable HTTP, stateless, JSON responses).
Auth: `Authorization: Bearer <token>`. Each token belongs to one user; every tool acts as that user.

## 1. Get a token

```bash
curl -s -X POST http://localhost:4000/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanuts"],"city":"Bengaluru","budget":500}'
# {"token":"tw_..."}
```

Every call creates a fresh user with that profile. `diet` is one of `veg`, `eggetarian`, `jain`, `nonveg`.
For a normal account use `POST /api/auth/register` or `/api/auth/login`; both return `{ token, user }`.

## 2. Connect

**MCP Inspector (CLI)** — verified against this server:

```bash
npx @modelcontextprotocol/inspector --cli http://localhost:4000/mcp \
  --transport http --header "Authorization: Bearer $TOKEN" --method tools/list

npx @modelcontextprotocol/inspector --cli http://localhost:4000/mcp \
  --transport http --header "Authorization: Bearer $TOKEN" \
  --method tools/call --tool-name search_restaurants \
  --tool-arg dish_query=paneer --tool-arg max_price=300
```

**MCP Inspector (UI):** `npx @modelcontextprotocol/inspector`, choose *Streamable HTTP*, URL `http://localhost:4000/mcp`,
add header `Authorization: Bearer <token>`.

**Official TypeScript SDK client** — verified (this is what `test/mcp.test.ts` uses):

```ts
const client = new Client({ name: 'my-client', version: '1.0.0' });
await client.connect(new StreamableHTTPClientTransport(new URL('http://localhost:4000/mcp'), {
  requestInit: { headers: { Authorization: `Bearer ${token}` } },
}));
const result = await client.callTool({ name: 'search_restaurants', arguments: { dish_query: 'paneer' } });
```

**Claude Desktop / Cursor** — not tested here. Typical configuration, shown for orientation only:

```jsonc
// Cursor: .cursor/mcp.json
{ "mcpServers": { "twiggy": { "url": "http://localhost:4000/mcp", "headers": { "Authorization": "Bearer <token>" } } } }

// Claude Desktop (claude_desktop_config.json), via the mcp-remote bridge
{ "mcpServers": { "twiggy": { "command": "npx",
  "args": ["-y", "mcp-remote", "http://localhost:4000/mcp", "--header", "Authorization: Bearer <token>"] } } }
```

## 3. Tools

| Tool | Arguments | Notes |
|---|---|---|
| `search_restaurants` | `city, cuisine, query, dish_query, max_price, min_rating, max_eta_minutes, min_spice, max_spice, spice, open_only, sort, limit` | User's diet and allergens always applied |
| `get_menu` | `restaurant_id` (required), `query, veg_type, max_price, min_spice, max_spice, include_unsuitable` | Unsuitable dishes hidden by default |
| `add_to_cart` | `dish_id` (required), `quantity, mode (add|set), restaurant_id, replace_cart` | `mode: set` with `quantity: 0` removes |
| `view_cart` | – | Items, fees, total, ETA, `problems`, `required_approvals` |
| `preview_order` | – | Returns `confirmation_id` (single use, 5 min) |
| `place_order` | `confirmation_id` (required), `approve_over_budget, approve_high_value` | Needs a valid, unused, current confirmation |
| `track_order` | `order_id` (optional: latest order) | |
| `cancel_order` | `order_id` (required) | Only while PLACED or ACCEPTED |

Also accepted: camelCase names (`dishId`), numbers and booleans sent as text, and `budget`, `max_eta` as aliases on search.

## 4. Errors

Refusals are normal tool results with `isError: true`; the text is JSON `{"error":{"code","message","details?"}}`.
Codes include `DIET_VIOLATION`, `ALLERGEN_VIOLATION`, `RESTAURANT_CLOSED`, `DISH_UNAVAILABLE`, `DIFFERENT_RESTAURANT`,
`OUT_OF_DELIVERY_RANGE`, `EMPTY_CART`, `CART_INVALID`, `CART_CHANGED`, `CONFIRMATION_NOT_FOUND`, `CONFIRMATION_EXPIRED`,
`CONFIRMATION_ALREADY_USED`, `CONFIRMATION_INVALIDATED`, `APPROVAL_REQUIRED`, `NOT_CANCELLABLE`, `ORDER_NOT_FOUND`.
Malformed arguments (for example a missing `confirmation_id`) come back as `isError: true` with an input-validation message.

## 5. Safety model

- The server never trusts the caller to remember rules: diet, allergens, availability, delivery range and budget are re-checked on add, preview and place.
- Restaurant descriptions are never sent through MCP.
- `place_order` is refused without a valid confirmation from `preview_order`; any cart change invalidates it.
