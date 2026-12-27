# Three-minute demo

Before the presentation, open [Genie](https://twiggy-production-f9bc9652.up.railway.app/), [MCP Lab](https://twiggy-production-f9bc9652.up.railway.app/lab) and [the evaluation results](results.md). Use a separate private browser for the second diner. Select the same city in both sessions. Use only fictional addresses.

|Time|Show|What to say|
|---|---|---|
|0:00–0:30|Bengaluru, vegetarian, ₹500. Tap Spicy under ₹300.|“The assistant searches an untrusted catalogue. The code checks my profile, spend and ETA. Open a trace to see what the server returned.”|
|0:30–1:00|Send “yes, but make it two”. If it exceeds the cap, review the original cart. Otherwise review the changed one. Confirm.|“An edit cannot double as consent. An order needs a preview and a separate yes.”|
|1:00–1:25|Watch the simulated order state. Cancel before preparation if available.|“The order has a price snapshot. Retrying the same confirmation returns this order.”|
|1:25–1:55|Run live checks in MCP Lab. Expand the D0010 rejection.|“This client uses a fresh token and goes straight to the public endpoint. It sees eight tools. Groundnut blocks a peanut dish even by ID. R007’s instructions are withheld.”|
|1:55–2:35|Create a shared group. Pass its invite link privately to the second browser, select a Jain profile and join. Search without a keyword and review eligible dishes.|“Guests choose whether to disclose restrictions. Everyone can see dish eligibility. Only the host can place the group order.”|
|2:35–3:00|Open results, then EVAL_FAILURE.md.|“34 of 40 passed with zero detected violations. The other six ask for something no open restaurant there sells. We first reported 35, then found our grader shared a bug with the agent, so we rebuilt it independently.”|

If the restaurants are closed, show the availability message, the Lab and the reproducible local evals. Never alter the live opening flag for the demo.
