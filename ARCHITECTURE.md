# Twiggy Genie architecture

## Implemented scope

Phase 7 adds a React browser app and `POST /api/chat` alongside the existing 28 REST endpoints and eight `/mcp` tools. Express serves everything on one port. Prisma ORM 7 manages PostgreSQL storage. The offline JSON repository supports public catalogue operations only.

## Phase 10.2 · Voice and shared expenses

The audio worklet captures 16 kHz mono samples on a user gesture. Only an explicit transcription click sends PCM to authenticated `POST /api/voice`. The server checks origin and CSRF, limits input to 480,000 bytes, creates a WAV header and forwards it to Groq Whisper. The per-process limits are six attempts per IP per minute, two concurrent operations and 100 uploads per 24-hour window. The text response only populates the composer. The application stores neither the recording nor a voice history. `GET /api/voice` reports configuration without contacting the provider.

Group transfer accepts an optional split method. Prices, membership and cart totals still come from the existing commerce service. A member sees the shared method at transfer. Equal splits allocate spare rupees in membership order starting with the host. The host's browser applies a breakdown only if its sum and cart revision match the authoritative cart. Splits, copied summaries and the local deadline helper never change purchase authorization.

## Phase 10 · Spending limits and shared outcomes

```mermaid
flowchart TD
    A[Preview with tighter limit] --> B[Lock cart and evaluate]
    B --> C[Save spending limit and revoke stale approvals]
    C --> D{Valid quote?}
    D -->|No| E[Commit limit and return rejection]
    D -->|Yes| F[Issue versioned approval]
    F --> G[Recheck at placement]
    G --> H[Order linked to cart version]
    I[Group transfer] --> J[Remember host cart version]
    J --> K[Member reads group status]
    H --> K
```

The preview transaction returns a business rejection as a value. That lets the spending cap commit before the HTTP or MCP error is raised. Unexpected failures still roll back. Only stricter money limits survive a failed preview. A retry cannot raise them. Clearing the cart or completing checkout resets them. The existing cart event stream reports committed revision changes.

While a group is open, reads and edits refresh member rules from PostgreSQL. The shared menu intersects dietary rules, and server checks run again at selection and transfer. A room remembers the transferred cart revision. Status lookup uses the unique cart ID and revision pair. Guests see only the shared outcome. The tracking clock supplies pending delivery milestones. A subsequent unrelated purchase cannot be mistaken for the group checkout. The room and its link to the cart remain process-local.

Meal suggestions use the authenticated menu and remaining cart limits. Meal windows are preference heuristics. The planner ranks distinct dishes sequentially by ETA, cost and rating. Selecting one still runs the server's cart checks. Conversation answers use the current choices, cart or owner-authorized tracking. Speech recognition fills a draft only. The model can propose a search, with approvals handled separately.

## Phase 9 · Browser, collaboration and evaluation

- The demo tab exchanges a profile for a fresh evaluation credential via the existing evaluator endpoint. It keeps the bearer in memory and authenticates fetch requests directly. Registered sessions still use HttpOnly cookies and event notifications. The trial refreshes its cart after its own writes. No credential appears in an invite.
- Authenticated `GET /api/dining/browse` calculates arrival times from the entire city before filtering dishes. It returns public fields only. Adding an item goes through the existing cart service. The client never decides the final payable amount.
- `POST /api/dining/groups` handles creation, joining, reading, choosing portions, leaving and transferring. A 96-bit random invite travels in the URL fragment and then a JSON body. Anyone with the invite and a same-city session can join. Members see aliases, picks and the shared budget. A join or edit checks the strictest diet, union of exclusions, personal share budgets and the host cap. Menus use the viewer’s eligible dishes intersected with the group’s dietary rules. The server rejects conflicting picks. Each room supports 12 people and expires after an hour. Five-second polling runs on the visible group page. Rooms are process-local and lost on restart. Use a shared transactional store before scaling horizontally.
- Transfer requires the current room version, a host credential and an empty cart. The server freezes changes during transfer, rechecks profiles and prices under database locks, combines quantities, applies normal cart rules and commits once. This ends collaboration. The host controls the resulting cart and must separately confirm checkout. Group picks are snapshots at transfer. Subsequent guest edits do not update the host's cart.
- `POST /api/dining/lab` accepts a fixed case key, enforces origin and session checks, caps concurrency at two and rate-limits requests. Each scenario runs inside a PostgreSQL transaction on a fresh identity and forces rollback. The offline evaluation replay is static, with only structured steps and timings. The scorer remains separate from request planning.
- The Rescue simulator operates on a sample selection in the browser. Original order snapshots, stage transitions and tracking streams remain unchanged.

## Phase 8 decisions and savings

- **Receipts.** The chat asks `search_restaurants` for optional `explain` output. The same pass that qualifies each dish counts each filter stage before pagination. The furthest stage reached per restaurant identifies the first filter that removed its last candidate. Counts are based on portions requested per listing, independent of other cart lines. Receipt details contain public menu facts only.
- **Trade-offs.** For an empty result, keep city, open status, quantity, diet, exclusions, dish, venue, ratings, spice and saved budget fixed. Compute nonnegative extra whole rupees and minutes relative to the effective request limits. Sort by extra price and then additional time. Retain only strictly decreasing times, breaking equal changes by total, ETA, rating and name. This takes O(n log n). At most three changes appear, including both extremes and one low normalized combined increase. A revision-bound click or explicit what-if request runs a fresh search. Current cart constraints still apply at the transaction boundary.
- **Savings.** `view_cart` accepts optional `suggestSavings`. An addition blocked by budget can also carry a proposal in its error details. The blocked order is never saved. Each suggestion uses exact matching dish names, restaurant, diet, Jain flag, spice and listed allergens. Menu rows with prep longer than the original longest kitchen time are excluded. Moving expensive portions to the cheapest remaining slots, capped at 20 per listing, minimises price within each independent group. At 25 listings the quadratic scan is bounded. Matching labels do not establish identical ingredients or portion sizes.
- **Approval.** The browser receives an offer revision and price, rating and preparation comparisons. The conversation holds the savings key. With explicit approval, `add_to_cart` accepts `operation=applySavings` and the key. For a blocked addition repeat its exact `proposedAdd` fields. Inside the existing owner transaction, the service re-reads locked rows, rebuilds the offer and checks its binding to the profile, cart, version, pricing, constraints and replacements. Only a cheaper revalidated result with no later ETA can be saved. One write invalidates old checkout confirmations and triggers the usual cart version notification. A savings approval cannot place an order. Lost, changed and already-applied offers require a fresh check.

## System design

Genie and external assistants both use the official MCP protocol over HTTP. The browser talks only to its own origin.

```mermaid
flowchart TB
  subgraph current["Implemented"]
    files["Restaurants and dishes"] --> loader["Validated menu"]
    loader --> cli["Validation CLI"]
    samples["Sample intents"] --> validation["Validate and discard expected outcomes"]
    validation --> cli
    loader --> json["In-memory JSON repository"]
    loader --> seed["Explicit seed transaction"]
    seed --> db[("PostgreSQL")]
    migrations["Prisma migrations"] -->|Direct connection| db
    postgres["Prisma repository"] -->|Pooled connection| db
    api["Express Commerce API"] --> routes["Routes and controllers"]
    browser["Browser session cookie"] --> api
    evaluator["Evaluation client"] -->|POST /api/eval/token| api
    routes --> auth["AuthService"]
    external["External MCP clients"] -->|Streamable HTTP| mcp["Express /mcp"]
    mcp -->|Bearer only| auth
    mcp --> tools["Request-scoped SDK server and Zod tools"]
    identity --> tools
    tools --> repo
    tools --> search
    tools --> commerce
    auth -->|Shared Prisma client| db
    auth --> identity["Current user and profile"]
    identity -->|Merge restrictions| search
    identity --> commerce["CommerceService"]
    commerce --> basket["Cart and checkout validation"]
    basket --> policy
    basket --> pricing
    basket --> delivery
    commerce --> timeline["Order history and simulator"]
    commerce -->|Transaction| db
    routes --> repo["MenuRepository"]
    repo -->|DATA_SOURCE=json| json
    repo -->|DATA_SOURCE=postgres| postgres
    routes --> search["Menu search"]
    repo --> search
    input["Search CLI"] --> search
    search --> policy["Diet and allergen policy"]
    search --> pricing["Portion pricing and limits"]
    search --> delivery["Destination and ETA"]
    search --> results["Matching dishes by restaurant"]
    ui["React, TypeScript and Vite"] -->|Account routes| api
    ui -->|POST /api/chat| chat["Session, CSRF and conversation"]
    chat --> auth
    chat --> agent["Rules and Zod plan"]
    chat --> approval["Checkout controller"]
    agent --> client["Official MCP client"]
    approval --> client
    client -->|Loopback Streamable HTTP| mcp
    chat -->|Server-Sent Events| ui
  end
```

## HTTP lifecycle and module boundaries

1. `src/config.ts` loads optional dotenv values without replacing shell overrides. `src/server.ts` validates configuration and constructs exactly one repository. In PostgreSQL mode Prisma connects on demand. Liveness stays independent of database availability. A missing or malformed connection setting fails startup. SIGINT and SIGTERM drain HTTP connections, then disconnect Prisma.
2. `src/repository.ts` defines `MenuRepository` and the explicit JSON adapter. `src/db/client.ts` creates one shared Prisma client using `@prisma/adapter-pg` and a pool capped at five connections per server process. `src/db/repository.ts` implements the same asynchronous methods using PostgreSQL. Neither implementation reads files per request. Database errors never select the JSON adapter.
3. `src/app.ts` creates the app without opening a port. It sets Helmet headers, JSON escaping, an origin allowlist for browsers, safe request logging and a 32 KiB JSON limit. Tests pass the app directly to Supertest.
4. `src/http/routes.ts` binds the public paths to `src/http/controllers.ts`. Controllers validate inputs with Zod, invoke the repository and services, then paginate the ordered results. `src/services/restaurants.ts` shares restaurant filtering and selects public restaurant fields explicitly.
5. `src/http/middleware.ts` returns JSON errors for invalid requests, missing resources and unexpected failures. Request logs contain only the method, route template, HTTP status and elapsed time. Neither logs nor error responses include stack traces, raw bodies or credentials.

| API path | Current responsibility |
| --- | --- |
| `GET /health` | Report that the Express process is alive. |
| `GET /health/ready` | Verify the JSON snapshot, or count restaurants, cities and dishes in one SQL statement. Return 503 for an incomplete or unreachable catalogue. |
| `GET /api/restaurants` | Browse available or closed restaurants using location, availability, name, cuisine and rating. |
| `GET /api/restaurants/:restaurantId` | Resolve an official ID and return public fields. |
| `GET /api/restaurants/:restaurantId/menu` | Browse a restaurant's dishes with sorting and pagination. |
| `POST /api/search` | Find eligible dishes for an anonymous profile or the current user. |
| `/api/auth/*` | Register, log in, log out, retrieve identity and manage personal tokens. |
| `GET /api/profile` and `PATCH /api/profile` | Read and edit only the current user's profile. |
| `POST /api/eval/token` | Create a fresh evaluation identity with one bearer token. |
| `POST /mcp` | Authenticate each message and let the official SDK handle negotiation, tool discovery and invocation. |
| `POST /api/chat` | Validate one action, bind a conversation to the authenticated credential, execute tools and stream safe events. |

See the [API examples](README.md#commerce-api) for field names, status codes and responses.

### Identity and access

1. `src/auth/profile.ts` validates strict Zod objects using the same city, allergen and diet definitions as the catalogue. Unknown fields fail validation. Registration normalises email and leaves the password unchanged. The database unique index decides concurrent registration races. A conflict becomes HTTP 409.
2. `src/auth/credentials.ts` uses Argon2id for human passwords with a fresh salt, 64 MiB of memory, three passes and one lane. Login selects a hash only for registered accounts. An unknown email still incurs the hashing cost and gets the same 401 as an incorrect password. See [OWASP password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).
3. `src/auth/service.ts` receives the shared Prisma client. Each credential starts with 32 random bytes from Node crypto encoded as base64url. The database stores a SHA-256 digest for lookup. This fast lookup works because the input is a high-entropy random secret. A user-chosen password needs the slower Argon2id algorithm. The service selects public fields explicitly.
4. A login sends the secret only as an HttpOnly, host-only cookie at `/` with `SameSite=Strict`. Production sets `Secure` and the `__Host-` prefix. The account router checks any supplied browser origin against `CORS_ORIGINS`. Login and registration require JSON. Cookie-authenticated mutations require a custom header, forcing a browser preflight across origins. Keep the allowlist narrow and serve the frontend and API on the same site. See [OWASP session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) and [CSRF guidance](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html).
5. The public evaluator endpoint ignores prior credentials. A nested Prisma write creates a user, profile and evaluation token together. Registration similarly creates the user and profile atomically. An evaluation account has no password or email. Token creation never consults sample intents. A personal bearer belongs to an existing registered account and requires a browser session created less than ten minutes ago.
6. `authenticate` in `src/auth/http.ts` resolves an explicit bearer first, otherwise a session cookie. A bad header cannot fall back to a cookie or anonymous search. Lookup requires an unrevoked, unexpired record, a compatible purpose and an existing owner and profile. Missing or invalid credentials on protected routes return 401. The middleware places the identity in `res.locals` for that request only. Queries use the authenticated user ID. Personal token revocation matches owner, purpose and token ID together.
7. Logout marks the current record revoked. Browser logout also clears the cookie. Other sessions stay active. Evaluation and personal tokens use the bearer header only. Personal tokens cannot change restrictions or issue credentials. MCP rejects cookie sessions even if supplied as bearer tokens.

### Authoritative search profile

Authenticated search fetches current preferences on every request. It retains the stored destination, takes the lower budget, combines allergen exclusions and applies the stricter of the two diets. In the current policy, Jain foods form a subset of vegetarian foods, followed by eggetarian and then nonvegetarian eligibility. A test checks all 16 diet pairs against every dish. If future diets overlap without forming subsets, evaluate both policies independently. Cart edits and checkout reuse the same diet comparison and dish policy.

### Current search data flow

1. The JSON path uses `loadMenu()` to validate both files. The PostgreSQL path fetches the profile city's restaurants and their dishes in a batched relation query, avoiding one query per restaurant. The query includes closed locations to keep the city fallback identical. Rows are ordered by original IDs. Only the separate `loadCatalogue()` path reads `intents.json` for validation.
2. `searchMenu(menu, profile, filters)` validates the request. It adds request-specific exclusions to the profile restrictions. Invalid inputs fail before searching.
3. `resolveDestination()` prefers the supplied latitude and longitude. For a city-only profile it averages all restaurant latitudes and longitudes in that city before filtering. This estimate stays fixed across dietary, budget and availability changes for the same v1 data.
4. The service indexes open restaurants in the profile city by ID after checking restaurant name, cuisine and rating. For each dish it finds the parent and calls `checkDish()`. A declared allergen wins over a diet mismatch. The same dish must meet the name, rating, Jain flag and spice constraints.
5. `calculatePrice()` multiplies whole rupees by quantity. `fitsBudget()` enforces the profile budget and price filters together. `estimateEtaMinutes()` adds preparation time to travel minutes rounded up at an assumed 20 km/h using Haversine distance. The result must be at most `maxEtaMinutes` when provided.
6. Only a passing dish creates or extends a restaurant group. A second map keeps one group per restaurant. The two maps allow a single scan of the dishes. The output includes matched dishes, totals, ETAs and the location source. Restaurant descriptions are omitted.
7. On explicit sorting, each restaurant ranks by the lowest price, highest dish rating or fastest ETA among its matching dishes. Original IDs break ties. HTTP pagination follows ranking and counts restaurants, so a page never splits a group.

## Data model

PostgreSQL stores eleven domain tables across the two diagrams below. Prisma keeps migration history separately. Zod checks the external source before insertion. Names such as `restaurant_id` match the source files. Each account is created with a profile. The database enforces at most one profile per user.

```mermaid
erDiagram
  RESTAURANTS ||--o{ DISHES : offers
  USERS ||--o| USER_PROFILES : owns
  USERS ||--o{ ACCESS_TOKENS : authenticates
  USERS {
    uuid id PK
    text name
    text email UK
    text passwordHash
    AccountType accountType
    timestamptz createdAt
    timestamptz updatedAt
  }
  USER_PROFILES {
    uuid id PK
    uuid userId FK,UK
    text address
    City city
    float8 lat
    float8 lng
    Diet diet
    AllergenArray allergens
    integer budget
    timestamptz createdAt
    timestamptz updatedAt
  }
  ACCESS_TOKENS {
    uuid id PK
    uuid userId FK
    char digest UK
    TokenPurpose purpose
    timestamptz expiresAt
    timestamptz createdAt
    timestamptz revokedAt
  }
  RESTAURANTS {
    text id PK
    text name
    City city
    text cuisine
    text description
    float8 lat
    float8 lng
    float8 rating
    text open_hours
    boolean is_open
    integer price_band
  }
  DISHES {
    text id PK
    text restaurant_id FK
    text name
    VegType veg_type
    boolean jain_friendly
    integer spice_level
    AllergenArray allergens
    integer price
    integer prep_minutes
    float8 rating
  }
```

| Record | Identity and fields | Relationship or purpose |
| --- | --- | --- |
| Restaurant | String `id`, name, city, cuisine, description, coordinates, rating, hours, open flag and price band | One restaurant can have many dishes. Descriptions are untrusted text. |
| Dish | String `id`, `restaurant_id`, name, `veg_type`, Jain flag, spice level, allergen labels, price, preparation time and rating | Each dish references an existing restaurant. IDs retain leading zeros. |
| User | UUID, name, type, timestamps and optional login credentials | Only registered users have a normalised email and a password hash. |
| UserProfile | Unique owner, optional address, city, optional coordinate pair, diet, exclusions and budget | A positive integer budget, paired in-range coordinates and valid allergen labels are enforced in SQL. |
| AccessToken | Owner, unique digest, purpose, creation, expiry and optional revocation time | Each credential has its own lifetime. The database checks digest format and timestamp ordering. |
| Sample intent | Numeric `id`, profile and request text | The validation loader checks `expect` and discards it. Search works without the intent file. |
| Search result | `locationSource` and restaurant groups, each containing matching dishes with `totalPrice` and `etaMinutes` | Each total covers the requested portions of one dish. |
| Policy decision | `allowed`, plus a reason when blocked and a list of conflicts for allergen rejections | A result computed from one dish and profile. |

### Integrity, seeding and indexes

Text IDs retain their original prefixes and leading zeros. The foreign key restricts removal or renaming of a referenced restaurant. Neither name column is unique. PostgreSQL enums represent the six cities, three dish categories and seven allergen labels. The native `Allergen[]` column preserves label order and accepts empty arrays. A missing list or a null element fails validation. Integer rupees avoid rounding during quantity calculations. Check constraints enforce positive price and preparation time, spice 0–5, valid ratings, coordinates, price bands and ID formats.

| Index | Purpose |
| --- | --- |
| `restaurants_pkey` | Unique ID and fast detail lookups. |
| `dishes_pkey` | Unique original dish IDs and deterministic identity for seed retries. |
| `restaurants_city_is_open_idx` | The leading city supports today's city lookup. Both columns can serve availability queries. The search centroid uses all restaurants in that city. |
| `dishes_restaurant_id_id_idx` | Fetch one menu or many related menus by restaurant ID in stable dish ID order. Also supports the foreign key. |
| Account UUID primary keys | Identify a user, profile or individual credential independently of editable fields. |
| `users_email_key` | Prevent duplicate registered email addresses. Multiple evaluation accounts can have null email. |
| `user_profiles_userId_key` | Fetch a profile by owner and enforce one-to-one ownership. |
| `access_tokens_digest_key` | Locate a credential without storing the raw secret. |
| `access_tokens_userId_purpose_createdAt_idx` | List personal tokens by owner and purpose in creation order. |
| `access_tokens_expiresAt_idx` | Support expiry range queries for future retention tasks. |

The second migration is an additive transaction. It reuses `City` and `Allergen`, adds `AccountType`, `Diet` and `TokenPurpose` and leaves the catalogue untouched. Both new foreign keys restrict owner deletion. Database integration tests use a transaction per account test and deliberately roll it back, including on success.

Prisma's ESM TypeScript generator writes under `src/generated/prisma`. The build compiles those files into `dist`. `prisma.config.ts` points administration at the direct connection. The server uses the pooled connection. No query or raw connection error is written to request logs.

The initial migration creates the enum types, tables, indexes and foreign key in a transaction. Both deployment commands apply reviewed migration files. The seed checks the official v1 totals and labels before writing. Two `createMany` operations insert parents first and skip existing IDs. The same transaction reads both tables and compares every field with the source. Unexpected existing data causes a rollback. The independent verifier reads tables separately to detect missing references and validates all fields through Zod. Readiness uses cheaper counts and cannot prove complete field equality.

## Commerce transactions

The third migration adds six tables in a single transaction. The existing account and catalogue tables remain the source of identity and current menu information.

```mermaid
erDiagram
  USERS ||--o| CARTS : owns
  CARTS ||--o{ CART_ITEMS : contains
  DISHES ||--o{ CART_ITEMS : references
  USERS ||--o{ ORDER_CONFIRMATIONS : authorizes
  CARTS ||--o{ ORDER_CONFIRMATIONS : versions
  RESTAURANTS ||--o{ ORDER_CONFIRMATIONS : quotes
  USERS ||--o{ ORDERS : places
  CARTS ||--o{ ORDERS : produces
  RESTAURANTS ||--o{ ORDERS : fulfills
  ORDERS ||--|{ ORDER_ITEMS : snapshots
  DISHES ||--o{ ORDER_ITEMS : identifies
  ORDERS ||--|{ ORDER_EVENTS : records
```

| Prisma model | What the row means | Important constraint or index |
| --- | --- | --- |
| `Cart` | A user's single reusable cart with an integer version and validated JSON limits. | Unique owner supports lookup and prevents two active carts. |
| `CartItem` | A current dish reference and 1–20 portions. | Composite key on cart and dish merges repeated additions. |
| `OrderConfirmation` | A one-use stage, expiry, owner, cart version, restaurant, price and fingerprints of the quote and profile. | Digest primary key for lookup. Cart and version index for revocation. Expiry index for future cleanup. |
| `Order` | Owner, source cart version, restaurant and delivery snapshots, amount, UTC creation time and four simulator offsets. | Unique cart and version prevent duplicate purchases. Owner, creation time and ID support stable history pagination. |
| `OrderItem` | Original ID, name, unit price, quantity and line total at purchase. | Order and dish form the key. SQL checks line arithmetic. |
| `OrderEvent` | A UTC milestone for one order. | Unique order and status prevent duplicate stages. |

Restrictive foreign keys protect history. SQL triggers reject updates and deletes of purchase headers and item snapshots. Timeline additions live separately. Address and coordinates are stored with the purchase for continuity. The API returns city, destination source and ETA, omitting the address and precise coordinates from order summaries.

### Walkthrough of a cart mutation

1. `src/commerce/http.ts` reuses the origin, authentication and cookie CSRF checks in `src/auth/http.ts`. Zod allows only the relevant fields on each route. The authenticated identity supplies the owner ID. A missing order and another user's order have the same 404.
2. `src/commerce/service.ts` opens a Prisma transaction and locks the owner's existing user row with `FOR UPDATE`. This also protects an initially absent cart. The service reads and locks the credential and current profile, checking expiry and revocation after the wait.
3. `src/commerce/cart.ts` computes a proposed set of lines in memory. It fetches the relevant dishes and city restaurants with parameterized shared locks. Descriptions never enter the quote. Explicit PostgreSQL `text[]` casts let the driver decode both allergen arrays consistently.
4. `src/commerce/rules.ts` merges active restrictions, checks every dish and calculates whole-cart money and ETA using the existing services. A structured decision reports a stable code, reason and relevant safe details. An invalid proposal leaves the previous cart intact. Viewing, removing or clearing blocked lines remains possible.
5. The service saves a material change with a version increment and revokes outstanding previews for the previous version. Two bulk writes replace a changed set of at most 25 menu lines. A no-op leaves the version alone. Removing then re-adding the same dish still increments the version twice.

### Checkout sequence

```mermaid
sequenceDiagram
  actor Buyer
  participant API as Commerce API
  participant DB as PostgreSQL
  Buyer->>API: Preview current cart
  API->>DB: Lock owner, validate, save stage 1 digest
  API-->>Buyer: Quote, expiry and first ID
  Buyer->>API: Approve and submit first ID
  API->>DB: Lock, revalidate, conditionally consume
  alt Payable above INR 2000
    API->>DB: Save stage 2 digest and commit
    API-->>Buyer: 202 with amount and second ID
    Buyer->>API: Approve again and submit second ID
    API->>DB: Lock, revalidate, conditionally consume
  end
  API->>DB: Create snapshots and PLACED, clear cart and revoke peers
  API->>DB: Check deadline and commit
  API-->>Buyer: 201 with purchase and timeline
```

Each approval uses a new opaque 32-byte secret. PostgreSQL stores its SHA-256 digest. A second digest binds the ordered lines, dish details, delivery point, ETA, constraints and totals. A separate profile digest includes the last update time. Checkout reloads the trusted rows and recomputes these values. Even a price change offset by another line cannot silently alter a purchase. The original amount and restaurant are also checked directly.

```mermaid
stateDiagram-v2
  [*] --> First: Preview
  First --> Purchased: Approve up to INR 2000
  First --> Second: Approve above INR 2000
  Second --> Purchased: Approve same quote again
  First --> Invalid: Expiry, revocation or changed quote
  Second --> Invalid: Expiry, revocation or changed quote
  Invalid --> First: New validated preview
  Purchased --> [*]
```

The two approval requests use separate transactions. No database lock is held while a human decides. A consumed first ID cannot be replayed. The API enforces credential sequencing. Only the conversation layer can verify that a person approved the displayed amount on two distinct turns.

### Concurrency and rollback

Transactions for one owner run in sequence across server instances. An edit that wins the lock invalidates the preview. If checkout wins, a subsequent add lands in the newly emptied cart. Shared locks prevent concurrent changes to the checked rows while purchasing. All code that changes an owner's cart or timeline must use the same lock discipline. This trades some concurrency for a straightforward implementation, especially for a busy account or a large city.

Placement conditionally updates one unused, unrevoked, unexpired digest. It checks the deadline again after the final writes before returning from the transaction. Any error rolls back consumption, snapshots, the first event and cart changes together. The unique cart-version index also prevents distinct IDs from purchasing the same revision. A repeated placement returns a conflict. Clients should check history after a lost response. There is no separate idempotency-key store.

### Persistent delivery simulator

```mermaid
stateDiagram-v2
  [*] --> PLACED
  PLACED --> ACCEPTED: 15 seconds
  ACCEPTED --> PREPARING: 45 seconds
  PREPARING --> OUT_FOR_DELIVERY: 90 seconds
  OUT_FOR_DELIVERY --> DELIVERED: 150 seconds
  PLACED --> CANCELLED: Owner cancels
  ACCEPTED --> CANCELLED: Owner cancels
  CANCELLED --> [*]
  DELIVERED --> [*]
```

All offsets are measured from placement. `src/commerce/orders.ts` compares the injected clock with the persisted order time and schedule. Each read or cancellation appends missing milestones in chronological order at the times they were due. A restart or configuration change cannot move an existing schedule. The last recorded event determines status. The enum order breaks timestamp ties for immediate cancellation. When cancellation is too late, the elapsed events commit before the HTTP 409 response. Delivered and cancelled orders stop progressing.

This design works when a process sleeps between requests and requires no timer, queue or worker. It needs a reasonably synchronized clock across instances. No new events are written while nobody reads an order. Future SSE delivery can use the same owner-scoped timeline. The menu ETA in minutes remains independent of simulator seconds.

## MCP transport and cross-assistant continuity

`src/mcp/transport.ts` runs after Helmet and the safe request logger, before REST JSON parsing. It checks any Origin against the exact allowlist, handles CORS preflight and requires a bearer token for operations. `AuthService` checks the digest, purpose, account, expiry and revocation on each request. A client can omit Origin. Browser cookies alone grant no access.

Each authenticated POST owns a fresh `McpServer` and `WebStandardStreamableHTTPServerTransport`. The adapter forwards the bounded body and protocol headers to the SDK, which handles JSON-RPC and returns a Web Response. Express writes its status and JSON bytes and closes the SDK server on response close. Stateless mode uses no session ID, SSE listener, sticky routing or shared user variable. A dropped connection does not undo a committed purchase.

```mermaid
sequenceDiagram
  participant A as Assistant A
  participant B as Assistant B
  participant M as Express /mcp and SDK
  participant S as Auth and commerce services
  participant P as PostgreSQL
  A->>M: initialize, initialized notification, tools/list
  Note over M,S: Each message authenticates independently
  A->>M: search_restaurants, add_to_cart
  M->>S: Validated arguments and server identity
  S->>P: Save cart for this user
  B->>M: view_cart with same account
  M-->>B: Same lines and version
  A->>M: preview_order
  M-->>A: Quote and single-use ID
  B->>M: add_to_cart with operation set
  M->>S: Validate new quantity
  S->>P: Increment version and revoke unused IDs
  A->>M: place_order with old approval
  M-->>A: CART_CHANGED
  A->>M: Fresh preview, then approved placement
  M->>S: Recheck and consume approval
  S->>P: Commit order, timeline and cleared cart together
  M-->>A: PLACED with order ID
  B->>M: track_order with same order ID
  M-->>B: Owner-scoped timeline
```

`src/mcp/schemas.ts` defines discovery and runtime contracts. `src/mcp/tools.ts` translates inputs directly to the same repository and services as REST. Search uses the saved city and intersects restrictions. The cart keeps explicit ordering limits. Both checkout stages follow the confirmation state machine above. A normal MCP result with `SECOND_CONFIRMATION_REQUIRED` means the client must show the amount and pause for a separate approval. MCP HTTP 202 acknowledges notifications. REST uses 202 for the second approval step.

**Deployment.** Use TLS for remote access. Preserve Authorization, Origin, Accept, Content-Type and MCP-Protocol-Version through the proxy. Disable body/header capture and caching of private responses. Use a shared seeded PostgreSQL database and budget pool connections across replicas. Building eight tool registrations per request costs CPU but makes identity isolation easy to audit. There is no schema migration for Phase 6.

## Web ordering and approval

```mermaid
sequenceDiagram
  participant U as Browser
  participant C as Chat controller
  participant A as Rules and conversation
  participant K as Checkout controller
  participant M as MCP over loopback
  U->>C: Session cookie, CSRF, conversation and action
  C->>C: Resolve account and issue temporary grant
  C->>A: Validated user turn
  A->>M: Search, then add on selection
  M-->>C: Typed results from shared services
  C-->>U: Stream choices, tool outcomes and cart
  U->>C: Review
  C->>K: Request preview
  K->>M: preview_order
  M-->>K: Quote and secret
  K-->>U: Safe quote with public revision
  U->>C: Explicit amount, stage and revision
  C->>K: Redeem only the matching pending quote
  K->>M: place_order using server-held secret
  alt First approval above ₹2000
    M-->>K: Stage two secret
    K-->>U: New revision, amount and separate decision
  else Placed
    M-->>A: Order ID
    A->>M: view_cart and track_order
    C-->>U: Empty cart and order timeline
  end
```

1. `web/main.tsx` sends relative URLs and stores only a random public conversation ID in session storage. A tab refresh restores the current cart and can resume the last order. The HttpOnly cookie remains browser-managed. BroadcastChannel carries account-change notices. Cart changes have a separate authenticated, version-only stream.
2. `src/chat/http.ts` requires the normal Origin, authentication and CSRF checks. A same-origin browser on the local listener is accepted. Public hosting needs its exact HTTPS origin in `CORS_ORIGINS`. The conversation key combines the validated credential record ID with the tab ID. Two credentials for one person share persistent commerce state while keeping their prompts and approvals separate.
3. `AuthService.delegate` generates a 30-second random bearer. Only MCP can resolve its digest back to the original credential record. Every MCP request rechecks the live user, token revocation, purpose and expiry. The client closes and deletes the grant in a finally block. No personal tokens are minted for browser turns. No raw token is put into the plan, event stream or browser JavaScript.
4. `src/chat/client.ts` uses the actual socket port and a fixed loopback host. The request body, Host header and planner cannot choose a destination. Each turn has six tool calls at most, a 25-second deadline, a six-second connect timeout and an eight-second tool timeout. SSE sends start, tool start/finish, reply, choices, menu, cart, review, order and done events as applicable. Client disconnect cancels pending work. A completed database commit can outlive a disconnect, so the browser never retries an uncertain mutation.
5. `src/chat/plan.ts` normalizes English and Hinglish into validated actions. Local rules run first. The optional Phase 7.2 router can refine eligible searches. The plan schema has no approval action. `agent.ts` stores the latest visible choices, clarification target, swap version and last order. It forwards applicable search limits when selecting a dish. A swap queries the current menu and eligible matches, filters to the same restaurant, then requires selection and a fresh version check. Final validation happens inside commerce transactions.
6. `src/chat/checkout.ts` is the only web component that supplies a confirmation secret to `place_order`. The browser receives a revision, amount, stage, quote and expiry. The exact button event must match the current revision, amount and stage. The server takes the pending secret out of circulation before awaiting placement. Text cannot approve. A second approval requires a new button and revision. Failed changes discard the previous approval. The existing transactional checks are authoritative even when another client edits the cart.
7. A bounded `watch` response calls `track_order` up to five times, four seconds apart. The browser renews the read stream until cancellation or delivery. Each response sends the initial status and subsequent changes. The simulator advances on reads. There is no always-on worker.

**Trade-offs.** Conversation state lives in one Express process, with 30-minute inactivity expiry, a 2,000-entry cap and one active foreground turn per conversation. A restart loses pending web approvals and conversational references. Orders and carts survive. Keep one instance for this milestone, enable loopback HTTP and disable proxy buffering for `/api/chat`. Multiple replicas would need shared conversation state or session affinity. The agent cannot verify a person's real consent outside the button interaction.

## Phase 7.1 decisions and live tracking

```mermaid
flowchart LR
  Input[Chat text] --> Normalise[Normalize then parse]
  Normalise --> Schema[Strict candidate schema]
  Schema --> State[Conversation per token and tab]
  State --> SDK[Official MCP client]
  SDK --> Tools[Authenticated tools]
  Tools --> Rules[Search and commerce services]
  Rules --> DB[(PostgreSQL)]
  Tools --> Validated[Validated tool output]
  Validated --> Events[Redacted SSE events]
  Events --> UI[Cards, receipts and tracking]
  UI -->|Explicit amount button| Gate[Checkout revision and stage check]
  Gate --> SDK
```

### Resolving a request

1. `normalize.ts` expands contractions and handles punctuation, currencies and number words. `plan.ts` extracts a restaurant before number conversion, then consumes durations and monetary limits before looking for quantity. The leftover dish phrase becomes a substring filter. Unrecognized restrictions and ambiguous selections trigger clarification.
2. `recommend.ts` checks clear conflicts against the authenticated profile. A narrower diet and the union of exclusions go to MCP. The tool independently reloads the trusted profile. `searchMenu` checks each dish. An optional callback reports an empty-result reason without changing the public REST response. For example, a time conflict requires an otherwise eligible, affordable candidate and no on-time candidates. When different constraints exclude different dishes the reason can be `COMBINATION`.
3. Search returns up to three restaurant groups with up to 25 dishes each. Genie shows up to six options at a time, initially taking up to two from each venue. It drains the remaining options before fetching another MCP page. Each displayed list gets a fresh revision. A number refers to that list, and an old button cannot select from a newer list. Explicit alternative searches remove the named dish, cuisine and venue and retain portion count, exclusions and limits. PostgreSQL rechecks mutations even if a displayed choice has aged.
4. `results.tsx` explains a portion total against the effective search limit. `activity.tsx` separately shows the full cart budget from commerce. Preparation comes from the dish and the travel estimate is ETA minus preparation. Badges compare the displayed choices only. The activity list receives allowlisted numeric arguments, operation names, durations and sanitized results. Raw tool payloads and approval secrets stay on the server.

### Two clocks, one order state

```mermaid
sequenceDiagram
  participant UI as Tracking card
  participant Chat as Chat SSE
  participant MCP as track_order
  participant DB as Order events
  UI->>Chat: Watch owned order
  loop Bounded watch
    Chat->>MCP: Authenticated read
    MCP->>DB: Record elapsed milestones under account lock
    DB-->>MCP: Order snapshot and timeline
    MCP-->>Chat: Status, canCancel, ETA, simulationDueAt
    Chat-->>UI: Snapshot on first read or status change
  end
```

The original estimate is placement time plus the quoted ETA. The accelerated due time is placement time plus the final offset saved on that order. `observedAt` lets the browser estimate clock skew. The countdown only changes a label. At zero the UI waits for a server update. `timeline.ts` uses persisted event timestamps, ignores shorter late snapshots for the same order and preserves terminal states. The browser stops watching after delivery or cancellation. An interrupted stream offers a manual status refresh. Cancellation eligibility comes from `canCancel` and the transaction rechecks it at submission.

Future Genie Rescue incidents can be separate, timestamped order events with an optional revised estimate. Extend the validated tracking output and render a separate notification, retaining the original estimate and milestones. No incidents, GPS data or delivery partners are synthesized here.

## Cart synchronization

```mermaid
sequenceDiagram
  participant Tab as Visible browser tab
  participant API as Express
  participant Other as Other assistant
  participant DB as PostgreSQL
  Tab->>API: GET /api/cart/events with session cookie
  API->>DB: Read owner's version after subscribing
  API-->>Tab: Current version via SSE
  Tab->>API: Initial chat sync via view_cart
  Other->>API: Authenticated MCP cart edit
  API->>DB: Commit edit and increment version
  API-->>Tab: New version only
  alt Newer than local snapshot
    Tab->>API: Chat sync via view_cart once idle
  else Already reflected by a local action
    Tab->>Tab: Skip duplicate read
  end
```

`CommerceService.run` publishes a changed version after its own transaction commits. Reads, unchanged writes and failed checkouts do not publish. A caller supplying a transaction owns the commit and gets no live signal. The event stream sends no items, credentials or approval IDs. A 25-second keepalive comment uses no database or MCP call. The connection ends on revocation, expiry, disconnect or after five minutes for reauthentication. A reconnect reads the current version to recover missed events. Notifications are local to one server process. Multiple instances would need a shared notification channel for immediate updates.

`web/cart-sync.ts` keeps the highest pending version while chat is busy. A fresh snapshot satisfies notifications for the same or older version. The browser closes its stream and pauses order watches while hidden. On return it subscribes again. Repeated window focus events do no work. A missing first event times out after ten seconds. Failed connections retry with backoff from five seconds to one minute, with fallback reads at most once a minute per visible subscription. No mutation is replayed. Manual refresh is still available. Unmount closes the subscription and aborts active requests.

## Phase 7.2 planning boundary

**Search scope.** `refinesSearch` separates an adjustment such as “under 200” from a new discovery such as “something spicy” or “mujhe kuch teekha”. Only an adjustment inherits the previous target, quantity, ranking and tighter limits. Each fresh search reapplies the authenticated profile. An empty dish name is valid. A schema-valid model clarification returns control to the original validated search, since the model sees only a subset of the constraints. Local ambiguity and safety failures still stop execution. A failed search clears the current list. A menu question and a cart-line question retain their own selection context. Stale button revisions cannot select from a newer page.

**Per-turn evidence.** Behind this answer shows the latest foreground action, including the accepted planning route, ordered provider attempts, timing, tokens and fallback reason for text searches. Automatic reads have their own count. The optional preferAI flag relaxes the complexity filter only. It cannot authorize a transaction or send arbitrary user text to a provider.

```mermaid
flowchart TD
  A[Authenticated chat event] --> B{Text message?}
  B -->|No| C[Existing action and approval checks]
  B -->|Yes| D[Discard old approval and parse locally]
  D --> E{Eligible complex search?}
  E -->|No or disabled| F[Local intent]
  E -->|Yes| G[Minimize input and reserve capacity]
  G --> H[Gemini]
  H -->|Transient error| I[Groq if eligible]
  G -->|Primary unavailable| I
  I -->|Unavailable| F
  H --> J[Strict schema and semantic checks]
  I --> J
  J -->|Refusal or invalid| K[Ask one local question]
  J -->|Model requests clarification| F
  J -->|Valid search| L[Merge with local constraints]
  L --> M[Conversation]
  F --> M
  C --> M
  M --> N[Authenticated MCP tools and commerce transactions]
```

**Who decides what?** `server.ts` creates one shared router per process. `app.ts` accepts an injected planner, defaulting to local rules in tests. `chat/http.ts` authenticates each turn, passes only the user ID for local quota accounting and a flag for earlier choices, and reports the plan via SSE. The existing conversation stays scoped to a token and tab. The model has no tool access. Its output cannot initiate an edit, preview, purchase, cancellation or approval.

**What leaves the server?** `chat/intent.ts` reconstructs a short phrase using a closed food and preference vocabulary. It withholds numeric limits, diet, exclusions, location, IDs and profile details. Unknown words, unsupported syntax and sensitive requests stay local. At most 240 normalized input characters and 32 permitted words are considered. The adapter sends only a fixed instruction, schema and `{words, dish, followUp}`. It never receives menus, descriptions, chat history, session data or order records. The boolean allows a filter-only continuation. Actual references resolve against current server-side choices and cart versions.

**How are suggestions checked?** Both adapters use the same strict Zod object with `kind`, `dish`, `rank` and `heat`. Dish text must match the locally extracted words. Sort and spice choices need evidence in those words. The server retains quantity, price boundaries, ETA, diet and allergens. It asks a local question on conflicts. `the second one` selects from the current list. `swap the paneer for something milder` requires a unique cart match or a numbered clarification. A swap proposal still requires selection and a version check.

**Failure handling.** `chat/providers.ts` uses fixed HTTPS URLs, no redirects and one POST per attempt. `chat/router.ts` permits one attempt per provider, 3.5 seconds each, with a 7.1-second planning deadline inside the 25-second chat limit. Stop aborts pending work. Network failure, timeout, 429 or 5xx can use the other provider before any tool execution. A refusal ends the turn with clarification. Invalid output also asks locally and pauses that provider for five minutes. HTTP 401/403 disables the affected adapter until restart. Other transient failures pause it for a minute by default. Rate limits respect retry hints and reset durations, with a 24-hour fallback for daily exhaustion. One subsequent eligible request probes recovery. No background requests run.

**Concurrency and observability.** The router synchronously reserves one attempt and 2,048 tokens against rolling provider limits before awaiting I/O. User limits count attempts across providers. Reported usage replaces the token reservation. Missing counts retain the reservation and appear as unknown. The SSE receipt carries only route, duration, attempted providers, attempt count, token count and a short reason. On shutdown, the server reports aggregate provider counts, reported usage, missing usage, timeouts, latency and fallbacks. No prompts or per-user metrics are logged. These counters reset on restart and cannot coordinate multiple replicas or enforce billing. The provider account settings remain the monetary boundary.

**Checkout continuity.** A message invalidates the outstanding review before awaiting planning. Approvals bypass providers entirely. Only the explicit amount-bound action can use the private server-side confirmation. A failed or interrupted mutation is never retried automatically. Refresh cart or order status before deciding what to do next. SSE watches keep reading the persisted order independently of planner availability.

## Evaluation boundary and future work

`scripts/eval-chat.ts` alone reads the official scenarios for this walkthrough. It requires a local `_test` database and creates a fresh evaluation identity for each scenario. The driver receives profile and text only, then follows the first suggestion through review. The independent scorer checks declared labels, totals, disallowed fields, approval sequencing and applicable expectations after execution. It records tool outcomes and durations without prompts, credentials, address or confirmation secrets. This is a local milestone check. It does not reproduce the organisers' evaluator.

The evaluator blocks non-loopback fetches in both modes. Its simulated provider echoes the permitted dish with default heat and rank, without access to expected outcomes. Real opt-in CLI checks use synthetic requests only and never construct a commerce service.

Future Genie Rescue can associate repeatable incident events with existing order IDs while preserving purchase snapshots and normal milestones. Substitutions need fresh approval. Preference inference, group ordering and incident processing remain future work.

## Trust boundaries

- Treat all external names and text as untrusted data. REST and MCP omit descriptions. The tools validate allowlisted fields before serializing both structured results and text. Names cannot authorize actions. Clients must keep credentials and confirmation IDs out of transcripts and logs.
- Keep sample intents and their expected outcomes outside the production catalogue import and model context. Future evaluations should compare outcomes only after the run.
- The search service validates profiles and filters at runtime using strict Zod objects. Unknown labels and unrecognised fields fail validation. The planner asks for clarification on ambiguous targets and unsupported restrictions.
- The decision covers declared labels only. A dish passing this check says nothing about unlisted ingredients, kitchen practices, stock or restaurant availability.

## Engineering trade-offs

| Choice | Benefit | Cost or limit |
| --- | --- | --- |
| Opaque database credentials | Revocation and profile edits take effect on the next authenticated request. | Each authenticated request needs a database lookup. Expired tokens and evaluation accounts have no cleanup job yet. |
| Per-process IP limits | Per minute, registration and login share 30 attempts, personal token creation gets 10, and evaluation gets an independent 600. | Limits restart with the process. Multiple servers need shared counters. Verify trusted proxy settings before relying on client IPs behind a load balancer. |
| Strict cookies and explicit browser origins | Reduces unintended cross-site access. | A frontend hosted on a different site would need a fresh review of cookie and CSRF settings. |
| Keep JSON for explicit development | Repeatable tests without database credentials. | The JSON snapshot needs a restart to pick up changes. |
| Query PostgreSQL by city with related dishes | Preserves the existing search rules and avoids N+1 queries. | A large city still returns all local dishes before ranking. Future scaling may require more database filtering. |
| Use counts for readiness | A single round trip checks both tables and six cities. | The fixed counts target v1. Change them deliberately for a later catalogue version. |
| Use strict TypeScript and Zod | TypeScript checks program code. Zod checks data that arrives at runtime. | New dataset versions may require schema changes, especially for new labels and counts. |
| Store seen IDs in sets | Detects duplicates and checks references in a single pass over each collection on average | Uses extra memory proportional to the number of IDs. |
| Keep the policy deterministic | Each rejection has a reason that can be reproduced in a unit test | The rules depend on structured labels and explicit diet definitions. |
| Estimate delivery locally | City-only profiles work offline with repeatable results. Real coordinates take priority. | Restaurant distribution affects the fallback point. A fixed speed cannot model roads or traffic. |
| Filter each dish before grouping | Every result has at least one dish satisfying all constraints at once. | The application performs sorting and pagination in memory. |
| Use real local records in tests | Verifies the exact competition IDs and data relationships | Tests require the official v1 files on each machine. |
| Stream chat over authenticated POST | Progress and actual tool events reach the browser incrementally. | Short tracking streams poll the MCP tool and use additional database reads. |

### Receipts and meal discovery

The UI reads paginated order snapshots from the authenticated orders endpoint. Tracking stops at delivery or cancellation. The display of a tracker is separate from its status, so a later conversation can hide a receipt without deleting it. Price comparison matches a saved dish and kitchen on the current profile-filtered menu. Discovery uses up to 20 recent orders, including cancellations, and excludes size variants by name. Both paths submit only an explicit dish ID and quantity to the normal cart endpoint for revalidation. They never approve an order.
