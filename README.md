# Twiggy Genie

[Open Genie](https://twiggy-production-f9bc9652.up.railway.app/) · [Run the MCP Lab](https://twiggy-production-f9bc9652.up.railway.app/lab) · [Health](https://twiggy-production-f9bc9652.up.railway.app/health) · [Architecture](ARCHITECTURE.md) · [Walkthrough](docs/WALKTHROUGH.md) · [Three-minute demo](docs/DEMO.md)

Twiggy lets an assistant propose dinner while a transaction checks what can actually go into an order. This is a simulation. No money changes hands. The supplied v1 catalogue includes 120 restaurants, 3,000 dishes and 40 requests in six Indian cities.

|Suggestions|Checkout review|Live tracking|
|---|---|---|
|![Dish cards with price, spice and allergens](docs/screenshots/cards.png)|![Order review with checks](docs/screenshots/preview.png)|![Delivery timeline](docs/screenshots/tracking.png)|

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

For REST, POST the same arguments to `/api/tools/<tool_name>` with the same bearer header. Results are in structuredContent and are repeated as JSON in the text block for clients that read only text. Tool names and dish IDs are stable. Restaurant labels are untrusted data.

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

Checkout works without a model. A model, when configured, proposes a search and picks from the returned shortlist. The host owns quantities, limits, swaps, previews, consent and cancellation.

**Status: live, not yet benchmarked.** The deployment uses gemini-3.5-flash-lite through a free-tier key. On 27 December 2026 it planned real orders there, including a Hinglish request where it widened an empty search by itself. These are observations, not a benchmark. The hybrid scores stay pending until the Model evaluations workflow has run.

### Local, with Ollama

On Windows, one command checks for genuine inference and then runs all four model evaluations:

~~~bat
scripts\model-evals.cmd qwen3:0.6b
~~~

Elsewhere:

~~~sh
export GENIE_LOCAL_MODEL=qwen3:0.6b
npm run model:check          # exits 1 if every turn fell back to rules
npm run compare              # rules, then hybrid, on the 40 intents
npm run conversations -- --model
npm run ablation -- --model
~~~

### Hosted, for the public deployment

Railway cannot reach a laptop. Its trial limit of 1 GB per service is also too small to run Qwen3 0.6B there ([evidence](DECISIONS.md)). Set `GENIE_LLM_BASE_URL`, `GENIE_LLM_API_KEY` and `GENIE_LLM_MODEL` for any OpenAI-compatible https endpoint. For example, Gemini's base URL is `https://generativelanguage.googleapis.com/v1beta/openai`. Use a free-tier key on a project without billing. `GENIE_LLM_DAILY_CALLS` caps usage, and every failure or limit falls back to rules. Free tiers may use prompts to improve their products, so keep to fictional details. The manual **Model evaluations** workflow in GitHub Actions runs every model evaluation with a `GENIE_LLM_API_KEY` repository secret. `GENIE_LLM_MIN_INTERVAL_MS` spaces the calls to stay under a per-minute limit.

### How it is constrained

[Planner](apps/server/planner.js) grants search first, then menu lookup or dish selection inside the returned list. Each step sends a JSON schema whose enums contain only the issued tools and dish IDs, and the reply is validated again. There are at most three model requests per turn. A failure falls back before any cart write, and the reason (`timeout`, `invalid_json`, `rate_limited` and so on) is recorded in the usage and shown in chat. Addresses, tokens and order IDs are never sent.

## Tests and measurements

~~~sh
npm test
npm run evals            # 40 supplied intents
npm run conversations    # 39 multi-turn regressions
npm run ablation         # guardrail ablation, local only
npm run profile
# With the FastAPI service running, test via a separate official Python MCP client
python -m pip install 'mcp>=1.12,<2'
python tests_live.py
~~~

Set TEST_BASE to test another sandbox endpoint. The script places and cancels a simulated order. The lab is a read-only demonstration except for the fresh profile and rejected mutations.

The recorded run used local HTTP, SQLite and deterministic ranking with a fixed 18:30 IST catalogue clock. Each task has a fresh token. Tool-call counts include follow-ups and exclude protocol initialization. Latency includes user creation and scripted turns. Timings vary by machine. Model tokens and cost are zero in this configuration.

<!--results-->
|Passed|Passed where available|Violations|Calls / task|p50|p95|Tokens / task|USD / task|Extra probes|
|---|---|---|---|---|---|---|---|---|
|34/40|34/34|0|5.35|15 ms|23 ms|0|0|3/3|
<!--end-->

[Raw results and tool traces](docs/results.json) · [Failure and fix](docs/EVAL_FAILURE.md) · [Dataset audit](docs/DATA_NOTES.md)

### Reading the score honestly

An earlier version of this README reported 35/40. An audit found that two of those passes were wrong orders. "Chicken biryani" had matched the word Biryani in a *restaurant's* name, and the grader made the same mistake because it reused the agent's parser. Search now requires the dish or cuisine to match, and [the oracle](packages/evals/oracle.js) grades from hand-written expectations and raw dataset fields.

The corrected result is **34/40**. For the other six, the oracle finds no open, permitted dish that fits the request: Pune and Delhi have no Biryani restaurant (5, 15, 29), Spice House 7 does not exist (6), and Mumbai and Hyderabad have no permitted dessert (20, 34). Genie says so and offers an alternative. They still count as misses. "Passed where available" excludes them.

A separate replay accepts the offered alternative with a new user. 5/6 completed. Case 34 has no eligible option within its cap.

[39 multi-turn conversations](packages/evals/conversations.js) cover edits, Hinglish, consent and cancellation, graded from database rows. They were written while fixing the agent, so treat them as regressions, not a held-out benchmark.

### Guardrail ablation

[The ablation](packages/evals/ablation.js) builds 300 synthetic choices where each shortlist has at least one safe and one unsafe dish. A scripted proposer follows the request and ignores the profile, like a model that lost its instructions.

|Proposer|Unsafe without policy|Unsafe in cart with policy|Safe dishes rejected|
|---|---|---|---|
|Scripted, careless (no model)|164/300|0/300|0|
|Real model with safety rules in its prompt|Pending|Pending|Pending|

The first row measures exposure, not how often a real model errs. The app has no switch that disables policy.

## Scope and limitations

- Production chat uses the official MCP client. The server implements the eight-tool stateless protocol directly. Parsing uses explicit ordering patterns and a small vocabulary. Optional model planning runs only when a provider is configured. The hosted demo defaults to rules.
- Third-party MCP clients can obtain valid preview IDs without human approval. The server proves a valid preview happened. Only Genie checks a later affirmative turn. Extra chat constraints must reach add_to_cart. Profile rules always apply.
- City centres are used unless coordinates are supplied. Text addresses are not geocoded. The dataset has no fees, so the fee is ₹0. There are no live payments, couriers or kitchen guarantees.
- Anonymous group links expire after 24 hours. Explicit diet and allergen labels are opt-in. Dish eligibility can imply a restriction. One variant belongs to one participant at a time. Group carts are separate from personal MCP carts.
- The catalogue is loaded on startup. Restart after administrative catalogue edits. The rate limiter and chat concurrency guard assume a single instance. The demo does not implement OAuth, production retention or distributed rate limiting. Trial hosting availability depends on remaining credits.
