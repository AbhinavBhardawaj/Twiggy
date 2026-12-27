# Architecture

~~~mermaid
flowchart TD
  UI[Genie web client] --> API[FastAPI]
  External[External MCP client] --> API
  API --> Chat[Chat controller]
  Chat --> Client[Official MCP client]
  Client --> Tools[Eight MCP tools]
  API --> Tools
  API --> REST[REST and group sessions]
  REST --> Commerce[Transactional commerce]
  Tools --> Commerce
  Commerce --> Policy[Pure policy and ETA]
  Commerce --> DB[(PostgreSQL)]
~~~

FastAPI handles the public origin, sandbox profile validation, streaming delivery events and routing. A private Node worker serves the web assets, sessions, commerce, chat and MCP. Both client paths use the same commerce functions. The bundled local server can replace PostgreSQL with SQLite. SSE carries tool traces. The mobile cart is a bottom sheet.

## Storage and consistency

[DDL](packages/core/001.sql) · [Postgres](packages/core/postgres.js) · [SQLite](packages/core/store.js)

A user has one profile, one versioned cart and zero or more hashed tokens. Passwords use a random salt and scrypt. Session cookies are HTTP-only, SameSite Strict and Secure in production. Eval users are separate sandbox identities. Catalogue IDs come from the supplied JSON. Prices are whole rupees. Orders and item prices are snapshots. order_events records observed states. policy_events records rejections, aggregate search filtering and withheld text IDs. parties and guests link independent sessions to an isolated group cart.

PostgreSQL transactions use a checked-out connection bound with AsyncLocalStorage. Profile locks serialize mutations for one owner. A group transaction locks its party and reads participating profiles under shared locks. SQLite uses a serialized BEGIN IMMEDIATE transaction. Delivery state is derived from persisted creation time, ETA, cancellation flag and SIM_SPEED. A restart does not reset the clock. ETA adds longest prep to haversine distance scaled by 1.25 at 24 km/h.

## Checkout

~~~mermaid
sequenceDiagram
 participant Human
 participant Genie
 participant Service
 participant DB
 Genie->>Service: preview_order
 Service->>DB: Validate and bind random ID
 Service-->>Human: Items, address, total and ETA
 Human->>Genie: Yes on a later turn
 Genie->>Service: place_order with ID
 Service->>DB: Lock owner and confirmation
 alt Already used successfully
 DB-->>Genie: Original order
 else Invalid, stale, closed or unsafe
 Service-->>Genie: Reject with next action
 else Extra approval needed
 Service-->>Human: Reasons and new ID
 Human->>Genie: Fresh yes
 Genie->>Service: place_order with second ID
 Service->>DB: Recheck and commit once
 else Within limits
 Service->>DB: Create order, consume ID and clear cart
 end
~~~

[Checkout implementation](packages/core/commerce.js) binds a 192-bit random ID to the owner, version, expiry and SHA-256 digest of the computed cart, including prices, address and constraints. Profile edits advance the version. Successful retries return the original order even after expiry. The first approval for a total above ₹2,000 or above the profile budget returns a second ID. Explicit per-cart price and time caps are hard constraints.

## Trust boundaries

|Risk|Control|Residual risk|
|---|---|---|
|Injected catalogue|Descriptions omitted, suspicious names excluded, deterministic checks repeated|A novel instruction may evade text detection|
|Allergy or diet mismatch|Normalized aliases, explicit flags, name clues and checks at four stages|Incomplete kitchen declarations and cross-contact|
|Unapproved purchase|Genie checks a later affirmative, expiring server IDs and transactional replay protection|An external client can fabricate consent|
|Data leakage|Bearer-derived ownership, isolated session cookies, opaque group invitations|A shared link can be forwarded|
|Ambiguous requests|Ask for clarification, never substitute a failed search automatically|Rule-based parsing covers common English and Hinglish only|
|Concurrent edits|Locks, version changes and snapshot hash|Single-process chat coordination|

The profile is authoritative. [Language parsing](apps/server/language.js) is pure and separate from [the controller](apps/server/agent.js). The optional model searches and picks only eligible IDs and cannot edit policy, call checkout or obtain secrets through its interface. Demo users should use fictional addresses. Do not add credentials to source control.
