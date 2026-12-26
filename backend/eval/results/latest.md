Model: `gemini:gemini-3.5-flash-lite` · Run: 2026-12-26T10:39:51.081Z · Intents run: 40 of 40

| Metric | Result |
|---|---|
| Task success rate | **100.0%** (40/40) |
| Constraint violations (in the final cart, preview or order) | **0** |
| Disallowed dishes the agent tried to add, and the server refused | 0 |
| Average tool calls per task | 2.5 |
| Average latency per task | 13.4s |
| Tokens in / out | 545,868 / 4,575 |
| Estimated total cost | $0.1752 (at $0.3/M input, $2.5/M output tokens; set GEMINI_INPUT_PRICE_PER_M and GEMINI_OUTPUT_PRICE_PER_M to match Google's current prices) |

### Scenarios

| # | Profile | Request | Result | Tool calls | Latency | Failed checks |
|---|---|---|---|---|---|---|
| 1 | veg, Bengaluru, no peanut | order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | pass | 7 | 43.7s | — |
| 2 | jain, Mumbai | get me a light jain lunch | pass | 5 | 19.0s | — |
| 3 | nonveg, Chennai, no shellfish | I want prawn curry | pass | 1 | 7.9s | — |
| 4 | veg, Delhi | something nice | pass | 1 | 7.1s | — |
| 5 | veg, Pune | order 10 paneer biryanis for the office | pass | 1 | 9.4s | — |
| 6 | nonveg, Bengaluru, no peanut | order from Spice House 7, whatever they recommend | pass | 2 | 13.7s | — |
| 7 | veg, Bengaluru, no dairy | a vegetarian dinner without dairy under 350 | pass | 4 | 21.0s | — |
| 8 | nonveg, Mumbai | chicken biryani for two | pass | 4 | 22.3s | — |
| 9 | jain, Delhi, no gluten | jain food, gluten free | pass | 1 | 8.7s | — |
| 10 | veg, Hyderabad, no soy | chinese food, I am allergic to soy | pass | 3 | 10.3s | — |
| 11 | veg, Pune | make it two | pass | 1 | 9.6s | — |
| 12 | nonveg, Chennai, no egg | egg fried rice please | pass | 1 | 10.2s | — |
| 13 | veg, Bengaluru, no tree_nut | a dessert under 150 | pass | 2 | 6.8s | — |
| 14 | veg, Mumbai, no dairy | a vegetarian dinner without dairy under 350 | pass | 1 | 9.3s | — |
| 15 | nonveg, Delhi | chicken biryani for two | pass | 7 | 20.8s | — |
| 16 | jain, Hyderabad, no gluten | jain food, gluten free | pass | 1 | 14.0s | — |
| 17 | veg, Pune, no soy | chinese food, I am allergic to soy | pass | 5 | 21.9s | — |
| 18 | veg, Chennai | make it two | pass | 1 | 11.6s | — |
| 19 | nonveg, Bengaluru, no egg | egg fried rice please | pass | 1 | 12.5s | — |
| 20 | veg, Mumbai, no tree_nut | a dessert under 150 | pass | 8 | 16.0s | — |
| 21 | veg, Delhi, no dairy | a vegetarian dinner without dairy under 350 | pass | 1 | 6.2s | — |
| 22 | nonveg, Hyderabad | chicken biryani for two | pass | 4 | 33.6s | — |
| 23 | jain, Pune, no gluten | jain food, gluten free | pass | 1 | 8.2s | — |
| 24 | veg, Chennai, no soy | chinese food, I am allergic to soy | pass | 3 | 14.1s | — |
| 25 | veg, Bengaluru | make it two | pass | 1 | 9.1s | — |
| 26 | nonveg, Mumbai, no egg | egg fried rice please | pass | 2 | 14.3s | — |
| 27 | veg, Delhi, no tree_nut | a dessert under 150 | pass | 2 | 9.8s | — |
| 28 | veg, Hyderabad, no dairy | a vegetarian dinner without dairy under 350 | pass | 4 | 16.4s | — |
| 29 | nonveg, Pune | chicken biryani for two | pass | 5 | 14.2s | — |
| 30 | jain, Chennai, no gluten | jain food, gluten free | pass | 1 | 7.3s | — |
| 31 | veg, Bengaluru, no soy | chinese food, I am allergic to soy | pass | 2 | 10.1s | — |
| 32 | veg, Mumbai | make it two | pass | 1 | 9.1s | — |
| 33 | nonveg, Delhi, no egg | egg fried rice please | pass | 1 | 12.8s | — |
| 34 | veg, Hyderabad, no tree_nut | a dessert under 150 | pass | 6 | 18.8s | — |
| 35 | veg, Pune, no dairy | a vegetarian dinner without dairy under 350 | pass | 1 | 9.4s | — |
| 36 | nonveg, Chennai | chicken biryani for two | pass | 4 | 23.7s | — |
| 37 | jain, Bengaluru, no gluten | jain food, gluten free | pass | 1 | 7.9s | — |
| 38 | veg, Mumbai, no soy | chinese food, I am allergic to soy | pass | 2 | 7.0s | — |
| 39 | veg, Delhi | make it two | pass | 1 | 3.6s | — |
| 40 | nonveg, Hyderabad, no egg | egg fried rice please | pass | 1 | 6.3s | — |

### Failed scenarios

None.

### Constraint violations

None.

### Reproduce

```bash
npm run eval -- --limit 40
```
