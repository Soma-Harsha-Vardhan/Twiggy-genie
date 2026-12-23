# Twiggy Genie architecture

## Implemented scope

Phase 4 adds ten account, profile and token routes to the six existing health and catalogue routes. Prisma ORM 7 manages the PostgreSQL catalogue and account data. The offline JSON repository supports public catalogue operations only. Checkout, the MCP server, the agent and the frontend remain planned.

## System design

The current and planned components are labelled separately. Dotted lines show future connections. Both Genie and external assistants will reach commerce operations through one MCP tool server.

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
    auth -->|Shared Prisma client| db
    auth --> identity["Current user and profile"]
    identity -->|Merge restrictions| search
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
  end

  subgraph planned["Planned — future phases"]
    ui["React, Vite and Tailwind CSS"] -->|HTTP| agent["Genie agent and MCP client"]
    agent -->|Server-Sent Events| ui
    agent <-->|Tool calling| llm["LLM"]
    agent -->|MCP| mcp["Shared MCP tool server"]
    external["External AI assistants"] -->|MCP| mcp
  end

  mcp -.->|HTTP| api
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

See the [API examples](README.md#commerce-api) for field names, status codes and responses.

### Identity and access

1. `src/auth/profile.ts` validates strict Zod objects using the same city, allergen and diet definitions as the catalogue. Unknown fields fail validation. Registration normalises email and leaves the password unchanged. The database unique index decides concurrent registration races. A conflict becomes HTTP 409.
2. `src/auth/credentials.ts` uses Argon2id for human passwords with a fresh salt, 64 MiB of memory, three passes and one lane. Login selects a hash only for registered accounts. An unknown email still incurs the hashing cost and gets the same 401 as an incorrect password. See [OWASP password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).
3. `src/auth/service.ts` receives the shared Prisma client. Each credential starts with 32 random bytes from Node crypto encoded as base64url. The database stores a SHA-256 digest for lookup. This fast lookup works because the input is a high-entropy random secret. A user-chosen password needs the slower Argon2id algorithm. The service selects public fields explicitly.
4. A login sends the secret only as an HttpOnly, host-only cookie at `/` with `SameSite=Strict`. Production sets `Secure` and the `__Host-` prefix. The account router checks any supplied browser origin against `CORS_ORIGINS`. Login and registration require JSON. Cookie-authenticated mutations require a custom header, forcing a browser preflight across origins. Keep the allowlist narrow and serve the frontend and API on the same site. See [OWASP session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) and [CSRF guidance](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html).
5. The public evaluator endpoint ignores prior credentials. A nested Prisma write creates a user, profile and evaluation token together. Registration similarly creates the user and profile atomically. An evaluation account has no password or email. Token creation never consults sample intents. A personal bearer belongs to an existing registered account and requires a browser session created less than ten minutes ago.
6. `authenticate` in `src/auth/http.ts` resolves an explicit bearer first, otherwise a session cookie. A bad header cannot fall back to a cookie or anonymous search. Lookup requires an unrevoked, unexpired record, a compatible purpose and an existing owner and profile. Missing or invalid credentials on protected routes return 401. The middleware places the identity in `res.locals` for that request only. Queries use the authenticated user ID. Personal token revocation matches owner, purpose and token ID together.
7. Logout marks the current record revoked. Browser logout also clears the cookie. Other sessions stay active. Evaluation and personal tokens use the bearer header only. Personal tokens cannot change restrictions or issue credentials. The future MCP service must resolve the same identity before invoking commerce operations.

### Authoritative search profile

Authenticated search fetches current preferences on every request. It retains the stored destination, takes the lower budget, combines allergen exclusions and applies the stricter of the two diets. In the current policy, Jain foods form a subset of vegetarian foods, followed by eggetarian and then nonvegetarian eligibility. A test checks all 16 diet pairs against every dish. If future diets overlap without forming subsets, evaluate both policies independently. The same stored identity and policy must govern future carts and checkout.

### Current search data flow

1. The JSON path uses `loadMenu()` to validate both files. The PostgreSQL path fetches the profile city's restaurants and their dishes in a batched relation query, avoiding one query per restaurant. The query includes closed locations to keep the city fallback identical. Rows are ordered by original IDs. Only the separate `loadCatalogue()` path reads `intents.json` for validation.
2. `searchMenu(menu, profile, filters)` validates the request. It adds request-specific exclusions to the profile restrictions. Invalid inputs fail before searching.
3. `resolveDestination()` prefers the supplied latitude and longitude. For a city-only profile it averages all restaurant latitudes and longitudes in that city before filtering. This estimate stays fixed across dietary, budget and availability changes for the same v1 data.
4. The service indexes open restaurants in the profile city by ID after checking restaurant name, cuisine and rating. For each dish it finds the parent and calls `checkDish()`. A declared allergen wins over a diet mismatch. The same dish must meet the name, rating, Jain flag and spice constraints.
5. `calculatePrice()` multiplies whole rupees by quantity. `fitsBudget()` enforces the profile budget and price filters together. `estimateEtaMinutes()` adds preparation time to travel minutes rounded up at an assumed 20 km/h using Haversine distance. The result must be at most `maxEtaMinutes` when provided.
6. Only a passing dish creates or extends a restaurant group. A second map keeps one group per restaurant. The two maps allow a single scan of the dishes. The output includes matched dishes, totals, ETAs and the location source. Restaurant descriptions are omitted.
7. On explicit sorting, each restaurant ranks by the lowest price, highest dish rating or fastest ETA among its matching dishes. Original IDs break ties. HTTP pagination follows ranking and counts restaurants, so a page never splits a group.

## Data model

PostgreSQL stores five domain tables. Prisma keeps migration history separately. Zod checks the external source before insertion. Names such as `restaurant_id` match the source files. Each account is created with a profile. The database enforces at most one profile per user.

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

## Future contract

`POST /api/eval/token` is implemented. The future authenticated endpoint `/mcp` will accept bearer credentials. Genie and external assistants must share these tools with their exact names.

```text
search_restaurants   get_menu       add_to_cart   view_cart
preview_order        place_order    track_order   cancel_order
```

Later migrations can link preference memory, per-user carts, group ordering, expiring one-time confirmation IDs, orders and price snapshots to the authenticated user ID. Status events, restaurant and delivery-partner incidents, Genie Rescue and AI evaluation records belong to later phases.

## Proposed request flow

1. The future browser sends a request to the Genie agent and receives progress through Server-Sent Events (SSE).
2. Genie uses a Model Context Protocol (MCP) client built with the official TypeScript SDK. Both Genie and external assistants call the same MCP tools with the same schemas. Genie has no private commerce shortcut.
3. The shared MCP server calls the Commerce API over HTTP, preserving the endpoint names above. The API owns all price, ETA, diet and allergen decisions. It will recheck restrictions before cart changes and checkout. Model-generated text cannot grant permission to bypass a restriction.
4. Before creating an order, the service would verify that the restaurant is open, recompute the total and require explicit confirmation of the current cart. Database transactions would protect the final write.

## Trust boundaries

- Treat all external names and text as untrusted data. HTTP restaurant responses and search results omit descriptions. The future MCP server should return structured fields and keep external content separate from instructions and tool authorization.
- Keep sample intents and their expected outcomes outside the production catalogue import and model context. Future evaluations should compare outcomes only after the run.
- The search service validates profiles and filters at runtime using strict Zod objects. Unknown labels and unrecognised fields fail validation. A future agent should clarify ambiguous restrictions.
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
| Plan SSE for progress updates | A server can stream status to the browser over HTTP | Client actions still need separate requests. Reconnect handling is future work. |
