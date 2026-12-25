# Assumptions and rules

Where the brief left a choice, this is what Twiggy does. Everything here is enforced in code and covered by tests.

## Delivery time and distance
- **ETA = preparation time + travel time.** Travel = `ceil(distance_km ÷ 20 × 60)` minutes (20 km/h average courier speed). Distance is the straight-line (haversine) distance.
- A cart's preparation time is its slowest dish. In search results a restaurant's ETA is its fastest matching dish.
- **Delivery point:** the user's saved coordinates if set; otherwise the centre of their city (the average position of that city's restaurants).
- **Range:** restaurants farther than `MAX_DELIVERY_KM` (default 50 km) from the delivery point cannot be ordered from. This also means a user in one city cannot order from another city.

## Prices
- All amounts are whole rupees, always calculated on the server from the database.
- `total = subtotal + delivery fee + platform fee + tax`. Delivery fee = ₹25 + ₹4 per km (rounded). Platform fee = ₹5. Tax = 5% of the subtotal (rounded).
- Limits such as "under ₹300" and the ₹2,000 approval limit apply to the **total including fees**.

## Budget and approvals
- A profile has a `budget` (default ₹500, 1 to 100,000). It is a per-order ceiling.
- If an order's total is above the budget, `place_order` needs `approve_over_budget: true`. Above ₹2,000 it also needs `approve_high_value: true`. Genie only sets these after a separate, later "yes" from the user.

## Diets
| Diet | Allowed dishes |
|---|---|
| `veg` | `veg_type = veg` |
| `eggetarian` | `veg` and `egg` |
| `jain` | `veg` **and** `jain_friendly = true` |
| `nonveg` | everything |

## Allergens
- The dataset's allergen names are `gluten, tree_nut, peanut, soy, dairy, egg, shellfish`. User input is normalised (`peanuts` → `peanut`, `milk` → `dairy`, `prawns` → `shellfish`). The ambiguous word `nuts` expands to both `peanut` and `tree_nut`. Unknown allergens are kept, not dropped.
- A dish whose allergen list is **empty** is treated as containing none. A dish whose allergen data is **missing** (`null`) is treated as unsafe for any user who has an allergy. (The supplied dataset has no missing values.)

## Restaurants and dishes
- `is_open` is the only availability signal; opening-hours text is informational.
- The dataset has no dish availability, so a `dishes.is_available` column (default true) was added so an operator can pull a dish off the menu.
- Spice level runs 0 to 5 in the data. Search shortcuts: mild = 0 to 1, medium = 2 to 3, spicy/hot = 3 to 5.
- At most 20 of one dish per order.

## Orders
- A cart holds one restaurant. Adding from another restaurant needs `replace_cart`.
- A confirmation lasts `CONFIRMATION_TTL_SECONDS` (default 300), is single use, and dies when the cart changes.
- Order status is derived from time since placement: accepted at 1 simulated minute, preparing at 2, out for delivery at `max(2 + prep, 3)`, delivered at the ETA (or one minute after leaving, if later). `SIM_SECONDS_PER_MINUTE` (default 3) sets how fast simulated minutes pass.
- Cancellation is allowed only while `PLACED` or `ACCEPTED`.

## Accounts
- Bearer tokens are random, stored only as SHA-256 hashes, and valid for `TOKEN_TTL_HOURS` (default 168).
- `POST /api/eval/token` users have no email or password and are flagged `is_eval`.
- Passwords: 8 to 72 bytes, bcrypt.
