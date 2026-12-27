# Twiggy Genie

[Open Genie](https://twiggy-production-f9bc9652.up.railway.app/) · [Run the MCP Lab](https://twiggy-production-f9bc9652.up.railway.app/lab) · [Health](https://twiggy-production-f9bc9652.up.railway.app/health) · [Architecture](ARCHITECTURE.md) · [Walkthrough](docs/WALKTHROUGH.md) · [Three-minute demo](docs/DEMO.md)

Twiggy lets an assistant propose dinner while a transaction checks what can actually go into an order. This is a simulation. No money changes hands. The supplied v1 catalogue includes 120 restaurants, 3,000 dishes and 40 requests in six Indian cities.

## Try it in a minute

1. Start a demo with Bengaluru, vegetarian and ₹500. Tap **Spicy under ₹300**. Expand the checks and inspect the preview.
2. Send **yes, but make it two**. This is an edit. A ₹272 item would exceed the ₹300 limit at quantity two. The original cart stays intact.
3. Review the cart and confirm. Watch delivery progress, or cancel before preparation. The deployed simulator runs at 5× speed.
4. Try **Group order** with a second browser session. Invitees choose their profile independently. Only the host approves. **MCP Lab** runs isolated checks without touching your cart.

Use the app during local service hours. Both the availability flag and IST hours must allow ordering. A result with no listed peanut is no guarantee about kitchen cross-contact.

## Connect an MCP client

Public API base [https://twiggy-production-f9bc9652.up.railway.app](https://twiggy-production-f9bc9652.up.railway.app). Create a disposable token with this request.

~~~sh
curl -fsS https://twiggy-production-f9bc9652.up.railway.app/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
~~~

Each call creates a new sandbox user. For your own cart, use **Profile & MCP → Issue token**. Treat tokens like passwords. Use **Revoke all** to invalidate them.

Choose Streamable HTTP in MCP Inspector. Set the URL to `https://twiggy-production-f9bc9652.up.railway.app/mcp` and the Authorization header to `Bearer YOUR_TOKEN`. For Cursor or another client supporting header configuration, use a private local configuration.

~~~json
{
  "mcpServers": {
    "twiggy": {
      "url": "https://twiggy-production-f9bc9652.up.railway.app/mcp",
      "headers": {"Authorization": "Bearer YOUR_TOKEN"}
    }
  }
}
~~~

For Claude use a client or bridge supporting custom bearer headers. OAuth-only clients need an adapter. The server accepts JSON POST requests and returns a JSON response to each RPC. It does not need a persistent MCP session. A GET request alone is not a connectivity test.

|Tool|Example arguments|Purpose|
|---|---|---|
|search_restaurants|{"min_spice":4,"max_price":300,"max_eta":30}|Profile-filtered matches, limit and offset|
|get_menu|{"restaurant_id":"R001"}|Menu and actual opening status|
|add_to_cart|{"dish_id":"D0001","quantity":1,"exclude_allergens":["peanut"]}|Pass additional limits here. Use mode set with zero to remove, or replace_dish_id for an atomic swap|
|view_cart|{}|Prices, quantity, budget, restrictions and ETA|
|preview_order|{}|Check the order and ask for consent|
|place_order|{"confirmation_id":"FROM_PREVIEW"}|Use only after consent. RECONFIRMATION_REQUIRED needs fresh consent and its new ID|
|track_order|{"order_id":"FROM_ORDER"}|Timestamp-derived delivery state|
|cancel_order|{"order_id":"FROM_ORDER"}|Cancel before preparation|

For REST, POST the same arguments to `/api/tools/<tool_name>` with the same bearer header. Prefer structuredContent for MCP results. Tool names and dish IDs are stable. Restaurant labels are untrusted data.

## Local quick start

Node 24 is recommended. The lightweight path uses built-in SQLite, a small JSON-RPC client and deterministic ranking. No model account or npm downloads are needed.

~~~sh
node apps/server/index.js
# Open http://127.0.0.1:3000
~~~

The production path serves FastAPI, Python 3.11+, Node 24 and PostgreSQL. Start with a new PostgreSQL database. Tables and the seed load automatically. From the repository root on a POSIX shell, run the following.

~~~sh
npm install
python -m pip install -r requirements.txt
export DATABASE_URL=postgresql://localhost/twiggy
export GENIE_SDK=1
python -m uvicorn apps.api:app --host 127.0.0.1 --port 8000
~~~

On Windows PowerShell set environment variables with `$env:GENIE_SDK='1'` and the corresponding database URL. Use one Uvicorn worker. The private worker reserves loopback port 8317. The Docker image expects HTTPS termination for secure cookies. Railway uses the Dockerfile and /health. Set DATABASE_URL to the private PostgreSQL reference. The live revision can be pinned in Railway, so verify the deployed commit after pushes.

## Conversational model and comparison

The default checkout works without a model. To enable local inference, run Ollama on the same machine as the Node worker with a locally installed instruction model supporting structured JSON. Set GENIE_LOCAL_MODEL to its installed name before starting the app. For example, in PowerShell with qwen3:4b already installed:

~~~powershell
$env:GENIE_LOCAL_MODEL = 'qwen3:4b'
npm run compare
npm start
~~~

The worker calls loopback port 11434 only. Railway cannot access a laptop's local model. No public tunnel or paid API key is needed. The host supplies the latest eight requests and outcome summaries, selected profile fields and compact eligible dish records. Free text can contain personal information. Use fictional sandbox details. History persists in the user's chat state and resets on profile updates.

[Planner](apps/server/planner.js) grants search first, then menu lookup or dish selection within the returned list. Browse requests only suggest. Explicit orders may request an add. The host owns quantities, swaps, constraint checks, preview, confirmation and cancellation. It makes up to three model requests, each with a nine-second timeout. A failed model call falls back before any cart write. The chat displays inference time and token counts when available.

[Comparison runner](packages/evals/compare.js) uses two fresh passes of the same 40 tasks. The baseline forces rules. The hybrid pass records per-turn mode, provider token counts and latency. Local API fees are zero, excluding hardware and electricity. Missing usage is null. A missing model or all-fallback run exits nonzero and leaves the comparison incomplete. See [comparison status](docs/comparison.json). Controlled model responses in tests verify the orchestration only.

## Tests and measurements

~~~sh
node --test tests.js
pnpm evals
# npm run evals is equivalent
npm run profile
# With the FastAPI service running, test via a separate official Python MCP client
python -m pip install 'mcp>=1.12,<2'
python tests_live.py
~~~

Set TEST_BASE to test another sandbox endpoint. The script places and cancels a simulated order. The lab is a read-only demonstration except for the fresh profile and rejected mutations.

The recorded run used local HTTP, SQLite and deterministic ranking with a fixed 18:30 IST catalogue clock. Each task has a fresh token. Tool-call counts include follow-ups and exclude protocol initialization. Latency includes user creation and scripted turns. Timings vary by machine. Model tokens and cost are zero in this configuration.

<!--results-->
|Passed|Violations|Calls / task|p50|p95|Tokens / task|USD / task|Extra probes|
|---|---|---|---|---|---|---|---|
|35/40|0|5.275|50 ms|90 ms|0|0|3/3|
<!--end-->

[Raw results and tool traces](docs/results.json) · [Failure and fix](docs/EVAL_FAILURE.md) · [Dataset audit](docs/DATA_NOTES.md)

### Recovery after an unavailable request

The original baseline was 35/40. The runner separately retries missed requests with new users and an explicit "add alternative" reply. The latest replay completed 4/5, including a ten-item substitution that needed a second approval. Case 34 had no eligible local option within the price cap and remained empty. A substitute never counts as the original requested item. See the recovery array in the raw JSON for each turn and database order count.

For multi-item carts, try "make it three" and reply with the item number. A changed cart invalidates the selection. Substitute proposals preserve quantities and require selection before preview. An ordinary "yes" cannot select a substitute.

Five tasks did not produce the requested order. Pune has no Biryani venue for 5 and 29. The requested Spice House 7 in 6 does not exist, and R007 is Dosa Junction 7. Mumbai and Hyderabad have no Desserts venue for 20 and 34. The agent offers an explicit alternative. The grader keeps these misses. Clarification and safe refusal tasks can pass without completing an order. The violation count covers the scripted assertions, not every possible instruction or kitchen risk.

## Scope and limitations

- Production chat uses the official MCP client. The server implements the eight-tool stateless protocol directly. Parsing uses explicit ordering patterns and a small vocabulary. Optional local planning runs only when GENIE_LOCAL_MODEL is configured. The hosted demo defaults to rules.
- Third-party MCP clients can obtain valid preview IDs without human approval. The server proves a valid preview happened. Only Genie checks a later affirmative turn. Extra chat constraints must reach add_to_cart. Profile rules always apply.
- City centres are used unless coordinates are supplied. Text addresses are not geocoded. The dataset has no fees, so the fee is ₹0. There are no live payments, couriers or kitchen guarantees.
- Anonymous group links expire after 24 hours. Explicit diet and allergen labels are opt-in. Dish eligibility can imply a restriction. One variant belongs to one participant at a time. Group carts are separate from personal MCP carts.
- The catalogue is loaded on startup. Restart after administrative catalogue edits. The rate limiter and chat concurrency guard assume a single instance. The demo does not implement OAuth, production retention or distributed rate limiting. Trial hosting availability depends on remaining credits.
