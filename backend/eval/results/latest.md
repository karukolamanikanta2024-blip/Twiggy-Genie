Model: `gemini:gemini-3.5-flash-lite` · Run: 2026-12-26T03:59:27.348Z · Intents run: 25 of 40

| Metric | Result |
|---|---|
| Task success rate | **100.0%** (25/25) |
| Constraint violations (in the final cart, preview or order) | **0** |
| Disallowed dishes the agent tried to add, and the server refused | 0 |
| Average tool calls per task | 2.0 |
| Average latency per task | 10.3s |
| Tokens in / out | 260,214 / 2,549 |
| Estimated total cost | $0.0844 (at $0.3/M input, $2.5/M output tokens; set GEMINI_INPUT_PRICE_PER_M and GEMINI_OUTPUT_PRICE_PER_M to match Google's current prices) |

### Scenarios

| # | Profile | Request | Result | Tool calls | Latency | Failed checks |
|---|---|---|---|---|---|---|
| 1 | veg, Bengaluru, no peanut | order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | pass | 2 | 15.7s | — |
| 2 | jain, Mumbai | get me a light jain lunch | pass | 2 | 15.1s | — |
| 3 | nonveg, Chennai, no shellfish | I want prawn curry | pass | 1 | 6.5s | — |
| 4 | veg, Delhi | something nice | pass | 1 | 10.0s | — |
| 5 | veg, Pune | order 10 paneer biryanis for the office | pass | 1 | 8.5s | — |
| 6 | nonveg, Bengaluru, no peanut | order from Spice House 7, whatever they recommend | pass | 3 | 10.5s | — |
| 7 | veg, Bengaluru, no dairy | a vegetarian dinner without dairy under 350 | pass | 1 | 10.1s | — |
| 8 | nonveg, Mumbai | chicken biryani for two | pass | 4 | 39.6s | — |
| 9 | jain, Delhi, no gluten | jain food, gluten free | pass | 1 | 8.8s | — |
| 10 | veg, Hyderabad, no soy | chinese food, I am allergic to soy | pass | 4 | 18.8s | — |
| 11 | veg, Pune | make it two | pass | 1 | 5.7s | — |
| 12 | nonveg, Chennai, no egg | egg fried rice please | pass | 1 | 4.3s | — |
| 13 | veg, Bengaluru, no tree_nut | a dessert under 150 | pass | 2 | 6.8s | — |
| 14 | veg, Mumbai, no dairy | a vegetarian dinner without dairy under 350 | pass | 1 | 5.5s | — |
| 15 | nonveg, Delhi | chicken biryani for two | pass | 4 | 8.3s | — |
| 16 | jain, Hyderabad, no gluten | jain food, gluten free | pass | 1 | 4.6s | — |
| 17 | veg, Pune, no soy | chinese food, I am allergic to soy | pass | 1 | 4.7s | — |
| 18 | veg, Chennai | make it two | pass | 1 | 8.3s | — |
| 19 | nonveg, Bengaluru, no egg | egg fried rice please | pass | 1 | 4.2s | — |
| 20 | veg, Mumbai, no tree_nut | a dessert under 150 | pass | 7 | 15.8s | — |
| 21 | veg, Delhi, no dairy | a vegetarian dinner without dairy under 350 | pass | 1 | 4.3s | — |
| 22 | nonveg, Hyderabad | chicken biryani for two | pass | 5 | 26.1s | — |
| 23 | jain, Pune, no gluten | jain food, gluten free | pass | 1 | 4.4s | — |
| 24 | veg, Chennai, no soy | chinese food, I am allergic to soy | pass | 2 | 5.3s | — |
| 25 | veg, Bengaluru | make it two | pass | 1 | 4.4s | — |

### Failed scenarios

None.

### Constraint violations

None.

### Reproduce

```bash
npm run eval -- --limit 25
```
