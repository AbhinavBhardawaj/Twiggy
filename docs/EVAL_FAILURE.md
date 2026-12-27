# Quantity edit lost a spending constraint

A regression run against the HTTP agent found a real failure after the initial 40-task run. The Bengaluru profile was vegetarian, avoided peanuts and had a ₹3,000 default budget.

1. “a dosa under 400” → view_cart → search_restaurants → add_to_cart → preview_order.
2. “make it 10” → view_cart → add_to_cart (set 10) → preview_order. The test expected blocked and got preview. No order had been placed.

The parser used the explicit limit to filter the first search. The cart only knew the higher profile budget. The fix passes max_total and max_eta with add_to_cart and retains the tightest supplied values on the cart. Validation runs inside the mutation transaction and again at checkout. The failed edit now leaves the original quantity intact and clears pending chat approval. A later “yes” cannot place it.

Reproduce with `node --test --test-name-pattern="quantity edit" tests.js`. The same regression passed after the change. This is separate from the five unmatched catalogue tasks. For those, the agent offers a one-item alternative and waits for “add alternative” before changing the cart.
