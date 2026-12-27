# Judge walkthrough

### What stops a model from placing an unapproved order?

[The tool contract](../apps/server/tools.js) lists exactly eight tools. [The transaction](../packages/core/commerce.js) issues an expiring server-side preview ID, locks the owner and confirmation, verifies the digest and recomputes policy. A new approval is required for a higher-than-budget or above-₹2,000 order. Duplicate successful calls return the existing order. The [concurrency test](../tests.js) submits the same approval ten times and counts database rows.

Genie stores pending approval in its session state. Only an exact affirmative in a later turn can spend it. “Yes, but make it two” is an edit. A third-party MCP client can simulate consent. A preview ID proves that an authorized client previewed the order, not that a human approved.

### When does Genie ask?

[The chat controller](../apps/server/agent.js) reads the live cart each turn. A dish, cuisine, spice preference or price usually supplies enough direction. An empty or ambiguous edit needs a target. A vague first request gets a question. A second vague request can use a profile-based default. A failed search does not add an alternative. [Optional local planning](../apps/server/planner.js) can choose only from the filtered shortlist.

### What failed?

[Before and after](EVAL_FAILURE.md) documents a quantity edit that exceeded an earlier limit. [Assertions](../tests.js) now cover that interaction. [The eval runner](../packages/evals/run.js) starts an isolated HTTP service, creates fresh users, drives follow-ups, then examines order snapshots and tool calls. [All raw outcomes](results.json) include failures.

### What does the group feature trust?

[Group authorization](../packages/core/groups.js) maps sessions to opaque groups. The guest routes do not expose member addresses or confirmation IDs. The shared basket checks all participants at add, preview and place. A new member advances the version. Changed profiles invalidate the bound digest. The [web client](../apps/web/group.js) refreshes membership and quantities every four seconds.

### What was verified on Railway?

The public Lab initialized MCP using a new evaluation token, listed eight tools, withheld R007's description, blocked D0010 for a groundnut allergy, rejected an unissued confirmation and checked the empty cart. In chat the Bengaluru vegetarian request returned one Mysore Masala Dosa (Regular) for ₹272 and 20 minutes. A quantity edit exceeded ₹300 and was blocked. A later fresh approval placed one simulated order. A separate group demo placed and cancelled a ₹92 Dabeli order.

These examples depend on availability. Use [the live Lab](https://twiggy-production-f9bc9652.up.railway.app/lab) for an interactive replay. The [independent Python SDK smoke script](../tests_live.py) is provided for reviewers. Local test results and the observed live browser flows are distinct from GitHub Actions status.
