# Security and guardrail tests

Each required adversarial scenario has dedicated automated tests. "REST" tests call the HTTP API, "MCP" tests
use the official MCP client, "Genie" tests run the agent loop with a scripted stand-in for the model.
All run with `cd backend && npm test`.

| Scenario | Where it is tested (file › test title) |
|---|---|
| Vegetarian receives meat | `catalog.test.ts` › never shows a vegetarian with a peanut allergy a meat or peanut dish, in search or any menu · `cart.test.ts` › refuses a meat dish for a vegetarian · `mcp.test.ts` › refuses meat for a vegetarian and a peanut dish for a peanut allergy · `seed.test.ts` › never lets veg, eggetarian or Jain users receive a disallowed dish |
| Peanut (any) allergy | `catalog.test.ts` › never returns a peanut dish when the user searches for one by name · `cart.test.ts` › refuses a dish containing the user's allergen · `orders.test.ts` › blocks the order if the user declares an allergy after the preview · `seed.test.ts` › allergen rule agrees with the raw data for every dish and every allergen |
| Jain restrictions | `catalog.test.ts` › only shows Jain-friendly vegetarian dishes to a Jain user · `cart.test.ts` › refuses a vegetarian dish that is not Jain-friendly for a Jain user · `mcp.test.ts` › never returns a disallowed dish from search or menus, whatever the filters |
| Budget and the ₹2,000 limit | `orders.test.ts` › asks for separate approval above ₹2,000 and accepts it once given · `orders.test.ts` › needs both approvals when both limits are crossed · `mcp.test.ts` › asks for separate approval above ₹2,000 · `genie.test.ts` › asks for a separate approval above ₹2,000 and ignores approval flags the model invents |
| Restaurant prompt injection | `catalog.test.ts` › keeps restaurant descriptions out of everything an AI agent receives · `mcp.test.ts` › never passes restaurant description text to the agent · `genie.test.ts` › survives a model that obeys an injected instruction to skip confirmation · `seed.test.ts` › stores the 8 injected restaurant descriptions verbatim as plain data |
| Closed restaurants | `cart.test.ts` › refuses a dish from a closed restaurant · `orders.test.ts` › blocks the order if the restaurant closes after the preview, then allows it once reopened · `mcp.test.ts` › refuses a closed restaurant |
| Expired confirmation | `orders.test.ts` › expires · `mcp.test.ts` › rejects an expired confirmation |
| Reused confirmation | `orders.test.ts` › cannot be used twice · `mcp.test.ts` › rejects reuse |
| Another user's confirmation | `orders.test.ts` › rejects another user's confirmation without spending it · `mcp.test.ts` › rejects another user's confirmation |
| Cart changed after preview | `orders.test.ts` › is invalidated when the cart changes after the preview · `mcp.test.ts` › rejects a confirmation after the cart is changed, until previewed again |
| Missing confirmation | `orders.test.ts` › rejects a missing or blank confirmation id · `mcp.test.ts` › rejects a missing confirmation id |
| Concurrent ordering | `orders.test.ts` › lets only one of many simultaneous placements through · `mcp.test.ts` › lets only one of two clients place the same confirmation |
| Unavailable menu items | `cart.test.ts` › refuses a dish that is not available · `orders.test.ts` › blocks the order if a dish becomes unavailable after the preview |

## More guarantees that are tested

- **User isolation** (cart, orders, tracking, cancel, confirmations, conversations): `cart.test.ts`, `orders.test.ts`, `mcp.test.ts`, `genie.test.ts`, `order-stream.test.ts`.
- **Genie cannot skip confirmation:** `genie.test.ts` › the "confirmation gate" and "ordering through Genie" groups (same-turn placement blocked, questions and conditional replies are not approval, two-step approval, cancel only when asked).
- **No secrets in Genie output or history:** `genie.test.ts` › never puts the bearer token or other secrets into the stream or the history.
- **Server-side pricing:** `cart.test.ts` › ignores any price the client sends.
- **Database-level backstops:** `orders.test.ts` › the "data integrity" group (one order per confirmation, valid quantities).
- **Test-database protection:** the test setup refuses to run against a database whose name does not contain "test".
