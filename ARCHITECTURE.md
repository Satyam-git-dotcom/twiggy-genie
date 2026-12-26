# How an order moves through Twiggy

Vercel serves the static frontend. Render runs Express and the MCP SDK at /mcp. Supabase PostgreSQL stores account and order state in the private twiggy schema. Local tests use SQLite and PGlite. The original D1 database is retained for recovery. The production Gemini planner receives the request text and cart count. The JSON catalogue remains bundled with the backend. The separate private admin Site reads its report from Render.

```mermaid
flowchart LR
  Web[Genie UI] -->|POST chat, SSE| Planner[Intent parser]
  Planner -->|JSON-RPC| MCP[SDK transport]
  Client[External assistant] -->|Bearer + Streamable HTTP| MCP
  MCP --> Tools[Zod validation and commerce]
  REST[Commerce HTTP API] --> Tools
  Tools --> Catalog[Restaurant and dish JSON]
  Tools --> State[(Supabase PostgreSQL)]
  State -->|Order snapshots| Stream[Render SSE handler]
  Stream -->|Status changes| Web
  Planner <-->|Text and cart count / proposed plan| Gemini[Gemini]
```

## Data model

| Record | Key and relationships | Stored data |
| --- | --- | --- |
| `twiggy.users` | `id` primary key, unique nullable `email` | Password hash for registered users, serialized `state` and integer `revision`. Guests have no credentials. |
| `twiggy.sessions` | `digest` primary key, `owner` references users.id | Expiry timestamp. Each login creates a separate session. |
| `twiggy.account_events` | Generated `id`, `owner` references users.id | Signup, login or logout and event time. |
| Catalogue JSON | Dish `restaurant_id` references restaurant `id` | Prices, allergens, dietary tags, preparation times and restaurant availability. |

The [PostgreSQL schema](postgres.js) stores cart lines as dish IDs mapped to quantities within user state. The same state holds one pending confirmation and a list of orders with item snapshots. Tracking resolves an order ID within that list. The simulator derives delivery progress from elapsed time.

## Trade-offs

- A single versioned state record lets checkout update the cart, confirmation and orders atomically. Large histories increase write size and concurrent edits can conflict.
- A bundled catalogue keeps evaluations reproducible. Menu or availability changes require redeployment.
- In-process MCP calls keep a chat turn in one transaction. Separate live SDK tests cover authentication and the HTTP transport.
- Rules keep checkout available during model outages. They understand fewer paraphrases, so live evaluations identify fallback responses separately.

## Trust boundaries

The API resolves an opaque 24-hour token by SHA-256 digest. Password hashes use PBKDF2-SHA256 with a random per-user UUID salt and 100,000 iterations. SQL values are bound parameters. An authenticated request loads only that user's state. The browser keeps its token in session storage. Signup and login create independent sessions. Logout revokes the current one.

One versioned user record contains profile, cart quantities, pending approval, conversation constraints and order snapshots. Changes commit with an optimistic revision check. Two simultaneous approvals can read the same state but only one can commit. A failed chat turn discards all intermediate writes. For a larger service, split order history into indexed rows and use transactions for inventory and payments. The demo has no payment or actual delivery.

## Why confirmation lives in code

The commerce service issues a random, user-scoped, single-use ID with a five-minute deadline. Edits, profile changes and new previews invalidate it. Placement re-reads current catalogue prices and safety flags. Above ₹2,000 the first valid placement request replaces the ID with a second challenge. The next approval consumes it. The server can enforce sequencing and replay prevention. An external assistant must still obtain genuine human consent. Genie only submits its own pending preview on an affirmative turn.

## Asking versus acting

Genie parses catalogue phrases, amounts, quantities, delivery times and dietary exclusions. An unclear request or a missing edit target gets one question. An empty result gets a refusal. Valid candidates are ranked by rating then ETA, or by price for light or inexpensive requests. The agent calls the SDK handler in process using JSON-RPC with the authenticated state. This avoids a second network hop and keeps an entire turn atomic. The browser renders text, never restaurant HTML. Descriptions are excluded even from tool responses.

Profile rules remain mandatory regardless of tool arguments. Jain requires both vegetarian and Jain-friendly flags. Eggetarian allows egg and veg. Dietary safety depends on supplied labels, which do not cover cross-contact. The seven supported allergens are peanut, tree_nut, egg, dairy, soy, gluten and shellfish. Unsupported profile allergens fail validation.

ETA adds prep minutes to straight-line travel at 30 km/h using a local geographic approximation. A cart uses the slowest dish. Coordinates default to the mean of restaurant locations in the city. Typed address text is for display and is not geocoded. The dataset's is_open flag is authoritative. Simulator time advances every 15 seconds through PLACED, ACCEPTED, PREPARING, OUT_FOR_DELIVERY and DELIVERED. Cancellation is available in the first two stages. The event stream reads the latest state every two seconds and emits changes.

## Operational limits

This is a simulator. Before real traffic, add rate limits to token creation and login, session cleanup, stronger password cost tuning, independent catalogue verification, audit logging and bounded order retention. The deterministic parser can miss paraphrases and compound requests. Review the displayed cart. Speech recognition depends on browser support and may use the browser vendor's service.

## Planner boundary

The planner proposes a constrained food category, spice preference or edit. Strict Zod validation rejects extra fields and unknown actions. Only the original user message can trigger approval. The commerce layer rechecks the authenticated user, live cart, profile and pending ID. Model proposals never provide dish prices, addresses or confirmation IDs. Network or schema failures use the original text. The server logs the planner selection in each stream.

## Owner-only reporting

A separate private Site serves the read-only dashboard. Its Worker checks platform identity and the configured OWNER_EMAIL for every request, and checks origin and a custom header on report requests. Never expose this Worker on an origin that accepts untrusted identity headers. The server-only ADMIN_KEY authenticates the report request to the commerce backend, which stores only ADMIN_DIGEST. Both sides fail closed if unconfigured. Credentials are configured with Sites secrets and excluded from the repository. The response uses no-store and projects only email, account events, session expiry times and order summaries. The account_events table records successful signup, login and explicit logout from deployment onward. Reports exclude guest and evaluation users.

## Shared orders

The host starts from one restaurant. A random capability in a URL fragment identifies the invitation. The server stores its SHA-256 digest, restaurant and expiry inside the host’s existing state. A guest uses a separate authenticated session. The group endpoint accepts a limited projection and single-dish additions, never a host session, delivery address or approval. The normal commerce checks apply to the host. The guest’s diet, allergens and per-dish budget further filter new additions. A group is not a guarantee that every item is safe for every guest.

Writes use the same optimistic revision check as checkout. An addition invalidates the host’s pending preview. Five-second polling keeps the interface simple at the cost of a short display delay. Anyone with a valid link can see the shared items and add a serving, so hosts should share privately and revoke the link when finished.
