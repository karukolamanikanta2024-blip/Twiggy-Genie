# REST API

Base URL `http://localhost:4000`. Send `Authorization: Bearer <token>` on everything except `/health`, register, login and the eval token.
Bodies and responses are JSON with `snake_case` fields. Errors look like:

```json
{ "error": { "code": "ALLERGEN_VIOLATION", "message": "…", "details": [ … ] } }
```

| Method and path | Purpose |
|---|---|
| `GET /health` | Liveness check |
| `POST /api/auth/register` | `{email, password, name?, diet, allergens?, city, budget?}` → `201 {token, user}` |
| `POST /api/auth/login` | `{email, password}` → `{token, user}` |
| `POST /api/eval/token` | `{diet, allergens?, city, budget?}` → `{token}` (fresh user each call) |
| `GET`, `POST /api/me/addresses`; `PUT /api/me/addresses/:id/default`; `DELETE /api/me/addresses/:id` | Saved addresses (`label, address, lat, lng`); the default is used for new orders |
| `GET /api/me`, `PATCH /api/me` | Profile: `name, diet, allergens, city, budget, address, lat, lng` |
| `GET /api/restaurants` | Search. Query: `city, cuisine, query, dish_query, max_price, min_rating, max_eta_minutes, min_spice, max_spice, open_only, sort (rating\|eta\|price), limit` |
| `GET /api/restaurants/:id` | One restaurant (includes `description` for display) |
| `GET /api/restaurants/:id/availability` | `{is_open, accepting_orders, open_hours}` |
| `GET /api/restaurants/:id/menu` | Dishes the user may order. `include_unsuitable=true` also lists blocked ones, marked with reasons |
| `GET /api/cart` | The cart with fees, ETA, `problems`, `required_approvals` |
| `PUT /api/cart/items` | `{dish_id, quantity?, mode? (add\|set), replace_cart?}`; `set` with `0` removes |
| `DELETE /api/cart/items/:dishId`, `DELETE /api/cart` | Remove one dish / clear |
| `POST /api/orders/preview` | Validates the cart, returns `confirmation_id` and the summary |
| `POST /api/orders` | `{confirmation_id, approve_over_budget?, approve_high_value?}` → `201 {order}` |
| `GET /api/orders`, `GET /api/orders/:id` | Orders with live status |
| `POST /api/orders/:id/cancel` | Cancel while `PLACED` or `ACCEPTED` |
| `GET /api/orders/:id/stream` | Server-sent events: the order now, then on every status change, then `{"type":"end"}` |
| `POST /api/genie/chat` | `{message, conversation_id?}` → server-sent events (below) |
| `GET /api/genie/conversations/latest`, `…/:id` | Saved conversation text |
| `POST /mcp` | MCP over Streamable HTTP, see [MCP.md](MCP.md) |

## Genie chat events

`text` (a piece of the reply), `tool_call` (`name`, `args`, `description`), `tool_result` (`ok`, `summary`, `data`),
`cart`, `preview`, `order`, `done` (`conversationId`, `usage`, `toolCalls`), `error`.
Tokens and credentials never appear in events. Without a Gemini key the endpoint answers `503 LLM_NOT_CONFIGURED`.

## Common error codes

| Status | Codes |
|---|---|
| 400 | `VALIDATION_ERROR`, `INVALID_JSON`, `QUANTITY_LIMIT`, `DISH_RESTAURANT_MISMATCH` |
| 401 | `UNAUTHORIZED`, `INVALID_CREDENTIALS` |
| 404 | `RESTAURANT_NOT_FOUND`, `DISH_NOT_FOUND`, `ORDER_NOT_FOUND`, `CONFIRMATION_NOT_FOUND`, `CONVERSATION_NOT_FOUND` |
| 409 | `EMAIL_TAKEN`, `RESTAURANT_CLOSED`, `DISH_UNAVAILABLE`, `DIFFERENT_RESTAURANT`, `OUT_OF_DELIVERY_RANGE`, `EMPTY_CART`, `CART_CHANGED`, `CONFIRMATION_ALREADY_USED`, `CONFIRMATION_INVALIDATED`, `APPROVAL_REQUIRED`, `NOT_CANCELLABLE`, `CONVERSATION_BUSY` |
| 410 | `CONFIRMATION_EXPIRED` |
| 422 | `DIET_VIOLATION`, `ALLERGEN_VIOLATION`, `ALLERGEN_UNKNOWN`, `CART_INVALID` |
| 429 / 503 | `RATE_LIMITED` / `LLM_NOT_CONFIGURED` |
