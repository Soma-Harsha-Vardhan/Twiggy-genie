# Twiggy Genie

A solo project for the India AI Open, AI Engineer Round 2 competition. The goal is a conversational food-ordering assistant that can search menus and respect a user's dietary restrictions.

**Phase 4 adds accounts, profiles, browser sessions and bearer tokens.** The Express API uses PostgreSQL and Prisma ORM 7 by default. Use PostgreSQL for the competition deployment. Explicit JSON mode supports offline catalogue browsing and public search. Account routes and authenticated search return 503 in that mode. Both repositories use the same TypeScript search, pricing, delivery and dietary rules.

## Quick start

Use Node.js 22.16.0 or newer with npm. Development was verified with Node.js 22.16.0, npm 11.12.1 and Git 2.47.0.windows.1 on Windows.

1. Open a terminal in the project root, where `package.json` lives.
2. For an offline walkthrough, use the official dataset layout below. If the folder is already there, leave it unchanged.
3. Install dependencies, run the isolated checks and select JSON for this PowerShell session.

```powershell
npm ci
npm run check
$env:DATA_SOURCE = 'json'
npm run dev
```

On Windows, `npm.cmd` works in place of `npm` if PowerShell blocks the npm script. On a machine where npm reports `UNABLE_TO_VERIFY_LEAF_SIGNATURE`, try `$env:NODE_OPTIONS = '--use-system-ca'` in a fresh PowerShell session before `npm ci`. This uses the Windows certificate store for that session.

### Dataset setup

Obtain the official v1 folder from the competition materials. Git ignores this local directory. Keep all six files together.

```text
data/twiggy_genie_v1/
  restaurants.json
  dishes.json
  intents.json
  restaurants.csv
  dishes.csv
  README.md
```

The JSON API loads and validates `restaurants.json` and `dishes.json` once at startup. The database seed and CLI search also use only these two files. Only offline validation and the isolated test suite require `intents.json`. Neither sample intents nor evaluation outcomes are stored in PostgreSQL. CSV files are unused.

## Neon and Prisma setup

1. In Neon's **Connect** panel select the intended branch, database and role. Copy the complete pooled connection string to `DATABASE_URL` in your private `.env`. Turn pooling off and copy the complete direct connection string for the same target to `DIRECT_URL`. A hostname alone cannot authenticate. Keep the provider's TLS options. Never paste credentials into commands, logs or version control.
2. Set `DATA_SOURCE=postgres` in the private file or use the PowerShell override below. The server never falls back to JSON after a connection failure.
3. Run these steps in order from a trusted machine with the official menu files. Stop on a failed command. Inspect the counts from `db:check` before the first deploy. A new public schema normally has zero tables and zero migration records. Investigate unrelated tables, conflicting objects or failed migrations before proceeding.

```powershell
$env:DATA_SOURCE = 'postgres'
npm.cmd ci
npm.cmd run db:generate
npm.cmd run db:check
```

### Upgrade a seeded Phase 3 database

Run the preflight above first. For this project alone, expect three public tables including Prisma history and one migration before the upgrade. Review [the accounts migration](prisma/migrations/20261223010000_accounts/migration.sql). It only adds account types, tables, constraints and indexes. Run the following in PowerShell with both URLs configured for the same development branch. The integration tests require the two menu files and roll back their test writes.

```powershell
npm.cmd run db:deploy
if ($LASTEXITCODE) { throw 'Migration failed' }
npm.cmd run db:check
if ($LASTEXITCODE) { throw 'Database check failed' }
npm.cmd run db:verify
if ($LASTEXITCODE) { throw 'Catalogue check failed' }
npm.cmd run test:db
```

Expect six public tables including Prisma history and two migration records after upgrade. Skip seeding on an existing verified branch. Run a token request as well as the catalogue readiness check before opening the deployment to evaluators.

### New empty database only

After confirming the target and reviewing the SQL under `prisma/migrations`, apply the migrations and import the catalogue.

```powershell
npm.cmd run db:deploy
npm.cmd run db:seed
npm.cmd run db:seed
npm.cmd run db:verify
npm.cmd run test:db
```

The second seed should report zero new rows. Both bulk inserts run inside one transaction. Existing IDs are skipped, then all fields are compared with the validated source before commit. A mismatch rolls back the transaction. The seed never updates or deletes pre-existing records. The application never seeds or migrates during startup.

For a connection failure, check the selected endpoint and network first. `ENOTFOUND` indicates the hostname could not be resolved before authentication. A DNS refusal must be resolved on the network that runs the commands. Keep certificate verification enabled. The supplied admin commands omit raw connection details.

### Database commands

| Command | Purpose |
| --- | --- |
| `npm run db:generate` | Generate the ESM TypeScript client under `src/generated/prisma`. No live connection is needed. |
| `npm run db:check` | Run `SELECT 1` and inspect public table and migration counts via both connections. |
| `npm run db:migrate` or `npm run db:deploy` | Both apply existing reviewed migrations with `prisma migrate deploy`. Neither creates a migration, resets the database or needs a shadow database. |
| `npm run db:seed` | Validate and insert the two official JSON arrays using the application connection. Requires insert permission. |
| `npm run db:verify` | Read both tables independently and check v1 totals, field types, ID uniqueness and foreign keys without any JSON files. |
| `npm run test:db` | Run eight catalogue and twelve account tests against a migrated, seeded test database or Neon test branch. These require local menu JSON for comparison. Seed replay and account fixtures run in transactions that roll back. |
| `npm run db:studio` | Start the administrative interface at `http://localhost:5555`. Keep it private and press Ctrl+C when finished. |

Use the [Prisma 7 client generator](https://www.prisma.io/docs/orm/v7/prisma-schema/overview/generators), [migration deployment](https://www.prisma.io/docs/orm/v7/prisma-migrate/workflows/development-and-production) and [explicit seed workflow](https://www.prisma.io/docs/orm/v7/prisma-migrate/workflows/seeding) for maintenance. Preserve applied migration files. Future changes belong in new reviewed migrations.

### Configuration and production startup

Copy `.env.example` only when you have no existing `.env`. Shell variables take precedence. Leave the future model settings empty.

| Variable | Behaviour |
| --- | --- |
| `DATA_SOURCE` | `postgres` by default, or `json` for explicit file-backed development. |
| `DATABASE_URL` | Pooled application connection for PostgreSQL mode, verification, integration tests and seeding. |
| `DIRECT_URL` | Direct connection for administration and migration deployment. The running API does not require it. |
| `PORT` | Defaults to 3000. Accepts ports 1–65535, including the value supplied by a cloud host. |
| `DATASET_DIR` | Defaults to `data/twiggy_genie_v1`. Use an absolute path or a path relative to the project root. |
| `CORS_ORIGINS` | Comma-separated exact origins, for example `http://localhost:5173,http://localhost:4173`. Omit trailing slashes. Empty grants no cross-origin browser access. |
| `NODE_ENV` | Set to `production` for deployment. The API suppresses stack traces in JSON responses in every mode. |
| `SESSION_TTL_HOURS` | Browser login lifetime, default 24 hours. |
| `EVAL_TOKEN_TTL_HOURS` | Evaluator bearer lifetime, default 48 hours. |
| `MCP_TOKEN_TTL_HOURS` | Personal bearer lifetime, default 720 hours (30 days). |

Each lifetime accepts whole hours from 1 through 8,760 and applies to newly issued credentials. Production browser access needs HTTPS and an exact frontend origin in `CORS_ORIGINS`, including the scheme and any nonstandard port. Keep the frontend and API on the same site for strict cookies.

### Fresh deployment with a previously seeded database

Build from a clean checkout with development dependencies installed. No dataset or database credentials are required for compilation. Provide the pooled connection through the hosting environment's secret settings before startup. Stop the development server first if reusing its port.

```powershell
npm ci
npm run build
$env:DATA_SOURCE = 'postgres'
$env:NODE_ENV = 'production'
$env:PORT = '3000'
npm start
```

The build compiles the generated Prisma Client into `dist/`. Deploy that directory alongside `package.json`, `package-lock.json` and runtime dependencies installed with `npm ci --omit=dev`. Use `npm start` and configure your host's readiness probe for `/health/ready`. PostgreSQL deployments require no menu files. Run migrations separately with the full developer toolchain. Keep the direct connection out of the runtime environment. Ctrl+C, SIGINT or SIGTERM stops new connections and allows up to ten seconds for requests to finish before closing the pool.

If a check fails, look for the file name, field path or record ID in the error. Confirm that you have the original v1 files and the right directory. Keep the official data unchanged.

### Verification commands

| Command | What it checks |
| --- | --- |
| `npm run typecheck` | Checks the source and test files using strict TypeScript. Writes no JavaScript. |
| `npm run validate:dataset` | Reads all three JSON files and verifies their structure and relationships. |
| `npm test` | Runs 14 catalogue, 13 policy, 11 service, 21 Supertest API, 2 readiness and 8 account tests without database access. |
| `npm run build` | Compiles the production JavaScript without test files. |
| `npm run check` | Runs the four commands above in order. Stops on the first failure. |
| `npm run dev` | Starts the Express API with automatic restarts on source changes. |
| `npm start` | Starts the compiled server after a build. |

A successful isolated check reports **120 restaurants, 6 cities, 3,000 dishes, 40 sample intents and 69 passing tests**. The separate database suite covers 20 more cases. Running conversations against sample intents remains future work.

## Commerce API

Use a second PowerShell terminal while the server runs. The examples use the default port.

```powershell
$base = 'http://127.0.0.1:3000'
Invoke-RestMethod "$base/health"
Invoke-RestMethod "$base/health/ready"
Invoke-RestMethod "$base/api/restaurants?city=Bengaluru&cuisine=South%20Indian&isOpen=true&limit=5"
Invoke-RestMethod "$base/api/restaurants/R001"
Invoke-RestMethod "$base/api/restaurants/R001/menu?sortBy=lowestPrice&page=1&limit=5"
```

| Endpoint | Input and result |
| --- | --- |
| `GET /health` | Returns `{"data":{"status":"ok"}}` when the HTTP process is alive. |
| `GET /health/ready` | Returns `{"data":{"status":"ready"}}` for an available catalogue or HTTP 503 with `NOT_READY` when the selected source is unavailable or incomplete. |
| `GET /api/restaurants` | Returns a `data` array. Optional query fields are `city`, `restaurantName`, `cuisine`, `isOpen`, `minRestaurantRating`, `sortBy`, `page` and `limit`. Sort by `id` or `highestRating`. |
| `GET /api/restaurants/:restaurantId` | Returns one restaurant under `data`. IDs include their original prefix and leading zeros. |
| `GET /api/restaurants/:restaurantId/menu` | Returns `data.restaurant` and `data.dishes`. Accepts `page`, `limit` and `sortBy` with `id`, `lowestPrice` or `highestRating`. |
| `POST /api/search` | Send a JSON body with `profile` and optional `filters`, `sortBy`, `page` and `limit`. Returns `data.locationSource` and `data.restaurants` with eligible dishes. |

Browsing includes closed restaurants by default. Use `isOpen=false` to see closed venues or `isOpen=true` to see open ones. Recommendations always require open restaurants. City names use dataset spelling. Name searches match part of a name and cuisine matches the full label, both ignoring case. Ratings run from 0 to 5.

### Search over HTTP

```powershell
$body = @{
  profile = @{ city = 'Bengaluru'; diet = 'veg'; allergens = @('peanut'); budget = 300 }
  filters = @{ minSpiceLevel = 4; priceBelow = 300; maxEtaMinutes = 30 }
  sortBy = 'fastestDelivery'
  page = 1
  limit = 1
} | ConvertTo-Json -Depth 5
Invoke-RestMethod "$base/api/search" -Method Post -ContentType 'application/json' -Body $body |
  ConvertTo-Json -Depth 8
```

The first page for this request with v1 contains one of four matching restaurant groups.

```json
{
  "data": {
    "locationSource": "city",
    "restaurants": [{
      "id": "R085", "name": "Sweet Corner 85", "city": "Bengaluru",
      "cuisine": "South Indian", "rating": 4.6, "is_open": true,
      "dishes": [{
        "id": "D2114", "restaurant_id": "R085", "name": "Mysore Masala Dosa (Regular)",
        "veg_type": "veg", "jain_friendly": false, "spice_level": 4,
        "allergens": [], "price": 272, "prep_minutes": 12, "rating": 4.7,
        "totalPrice": 272, "etaMinutes": 19
      }]
    }]
  },
  "pagination": { "page": 1, "limit": 1, "total": 4, "totalPages": 4 }
}
```

Lists default to page 1 and 25 items. The limit is 1–50 and the maximum page number is 1,000,000. Search pages count restaurants and keep all their matching dishes together. A page beyond the results returns an empty list. Search preserves catalogue order by default. Choose `lowestPrice` (portion total), `highestRating` (dish rating) or `fastestDelivery` (ETA) to sort dishes and rank each restaurant by its best matching dish. Ties use ascending dish IDs within a group and restaurant IDs between groups.

### Errors and request limits

Send uncompressed JSON up to 32 KiB. The API returns 400 for invalid fields, malformed IDs or malformed JSON, 404 for unknown routes or missing restaurant IDs, 413 for oversized bodies, 415 for unsupported media and 500 for unexpected failures. An empty search is a successful response. A lookup for `R999` returns the following 404 response.

```json
{"error":{"code":"RESTAURANT_NOT_FOUND","message":"Restaurant not found"}}
```

Validation errors can include `error.issues` with field paths and issue codes. Requests are logged by method, route template, status and elapsed time. Logs omit user input, headers and credentials. Helmet sets response headers. CORS controls browser access. Catalogue browsing and anonymous search remain public.

## Authentication and profiles

Run the PostgreSQL server with `npm.cmd run dev` after migration. For a deployed API, use HTTPS. All requests with bodies use JSON. Account responses use `Cache-Control: no-store`. Registration and login are separate steps.

| Endpoint | Successful result and access |
| --- | --- |
| `POST /api/auth/register` | Public. Supply `name`, `email`, `password` and `profile`. 201 with `data` containing `id`, `name`, `email`, `accountType` and `profile`. |
| `POST /api/auth/login` | Public. Send `email` and `password`. 200 with `data.user`, `data.expiresAt` and an HttpOnly session cookie. |
| `GET /api/auth/me` | Cookie or bearer. 200 with the current user and nested profile in `data`. |
| `POST /api/auth/logout` | Cookie or bearer. Empty request. Revokes only the current credential, clears a session cookie when used and returns 204. |
| `GET /api/profile` | Cookie or bearer. 200 with `name` and profile fields together in `data`. |
| `PATCH /api/profile` | Session or evaluation bearer. Send one or more editable fields directly. 200 with the updated profile. |
| `POST /api/eval/token` | Public. 200 with a newly issued token as the only top-level key. |
| `POST /api/auth/mcp-tokens` | Registered session less than ten minutes old. Empty request. 201 with `data.token` and metadata. Save the bearer securely now. |
| `GET /api/auth/mcp-tokens` | Registered session. 200 with metadata for the owner's personal tokens, including revoked ones. Fields are `id`, `createdAt`, `expiresAt` and `revokedAt`. |
| `DELETE /api/auth/mcp-tokens/:tokenId` | Registered session. Use the metadata UUID. 204 on revocation. Unknown, already revoked and other users' IDs return 404. |

Strict schemas reject unexpected fields such as `userId` and `role`. Invalid input returns 400, duplicate email returns 409 and incorrect credentials return 401. A disallowed operation or browser origin returns 403. An exceeded request limit returns 429 with `Retry-After`.

### Evaluator contract

Send `POST /api/eval/token` directly, with no prior login. The evaluator can use the following complete body.

```json
{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}
```

The HTTP 200 response has exactly this shape. The string below represents the newly generated secret.

```json
{"token":"generated_bearer_token"}
```

Every successful call creates a separate account, even for identical input. Supply `city` (Bengaluru, Mumbai, Delhi, Hyderabad, Chennai or Pune), `diet` and an `allergens` array. See [diet rules](#diet-rules) for the exact labels. Registration uses the same profile. A missing budget defaults to ₹500 for either account type. A supplied budget must be positive whole rupees. Address and a complete `coordinates` pair are optional. City-only profiles use the existing restaurant centroid for delivery estimates.

Use `Authorization: Bearer <token>` for each protected request. The following PowerShell example keeps the credential out of the console. It creates a persistent evaluation account, so use a development branch for manual testing.

```powershell
$base = 'http://127.0.0.1:3000'
$sample = '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
$issued = Invoke-RestMethod "$base/api/eval/token" -Method Post -ContentType 'application/json' -Body $sample
$headers = @{ Authorization = "Bearer $($issued.token)" }
try {
  (Invoke-RestMethod "$base/api/auth/me" -Headers $headers).data.accountType
  $query = '{"filters":{"minSpiceLevel":4,"priceBelow":300,"maxEtaMinutes":30},"sortBy":"fastestDelivery"}'
  $result = Invoke-RestMethod "$base/api/search" -Headers $headers -Method Post -ContentType 'application/json' -Body $query
  $result.pagination
} finally {
  Invoke-RestMethod "$base/api/auth/logout" -Headers $headers -Method Post
  Remove-Variable issued, headers
}
```

### Registered browser account

Emails are trimmed and lowercased. Choose a password of 15–128 characters. The API stores a salted Argon2id hash. Use a test address on your development branch. This PowerShell example prompts privately and keeps the cookie in memory. The account persists after logout.

```powershell
$base = 'http://127.0.0.1:3000'
$email = Read-Host 'Test email'
$secret = Read-Host 'Test password' -AsSecureString
$login = @{ email = $email; password = [System.Net.NetworkCredential]::new('', $secret).Password }
$signup = $login + @{
  name = 'Example user'
  profile = @{ city = 'Bengaluru'; diet = 'veg'; allergens = @('peanut'); budget = 500 }
}
try {
  $registered = Invoke-RestMethod "$base/api/auth/register" -Method Post -ContentType 'application/json' -Body ($signup | ConvertTo-Json -Depth 4)
  $signedIn = Invoke-RestMethod "$base/api/auth/login" -Method Post -ContentType 'application/json' -Body ($login | ConvertTo-Json) -SessionVariable browser
} finally {
  Remove-Variable login, signup, secret
}
$csrf = @{ 'X-Genie-CSRF' = '1' }
$updated = Invoke-RestMethod "$base/api/profile" -Method Patch -WebSession $browser -Headers $csrf -ContentType 'application/json' -Body '{"address":"Example delivery address"}'
$updated.data.city
$personal = Invoke-RestMethod "$base/api/auth/mcp-tokens" -Method Post -WebSession $browser -Headers $csrf
$id = $personal.data.id
Remove-Variable personal
Invoke-RestMethod "$base/api/auth/mcp-tokens/$id" -Method Delete -WebSession $browser -Headers $csrf
Invoke-RestMethod "$base/api/auth/logout" -Method Post -WebSession $browser -Headers $csrf
Remove-Variable browser
```

Browsers should use `credentials: "include"`. For cookie-authenticated profile changes, token issuance, token revocation and logout, send `X-Genie-CSRF: 1`. This custom header and the configured origin check work alongside `SameSite=Strict`. Production adds `Secure` and uses the `__Host-` prefix. Login returns the session credential only through the cookie. Personal tokens can read the profile and search on behalf of the user. They cannot edit the profile or manage more tokens.

Patch fields are `name`, `address`, `city`, `coordinates`, `diet`, `allergens` and `budget`. Omitted fields stay unchanged. Send `null` to clear an address or coordinates. Changing city clears previous coordinates unless a new pair is supplied. An explicit allergen array replaces the old one.

An authenticated `POST /api/search` accepts `{}` or the usual filters and an optional partial `profile`. The server reads the saved city and coordinates, enforces the more restrictive diet and lower budget, and combines all allergen exclusions. Update the profile to change the destination. Invalid or expired credentials return 401 even when a public profile is supplied. The CLI and anonymous HTTP searches still require a complete profile.

## Search from the command line

Run this PowerShell example from the project root. It asks for vegetarian dishes in Bengaluru with no listed peanut, spice level 4 or 5, a price under ₹300 and estimated delivery within 30 minutes.

```powershell
'{"profile":{"city":"Bengaluru","diet":"veg","allergens":["peanut"]},"filters":{"minSpiceLevel":4,"priceBelow":300,"maxEtaMinutes":30}}' | npm.cmd run search --silent
```

The command prints JSON. Each restaurant includes only dishes that individually pass **every** rule. A cheap mild dish and an expensive spicy dish cannot jointly satisfy the request. An empty `restaurants` list means no dish qualified. The service never relaxes restrictions to fill the list.

### Request fields

| Field | Meaning |
| --- | --- |
| `profile.city` | Required. Use one of the six v1 city names with its original spelling. Only open restaurants in this city qualify. |
| `profile.diet` | Required. Use `veg`, `jain`, `eggetarian` or `nonveg`. |
| `profile.allergens` | Required array of excluded labels. Use `[]` for no exclusions. |
| `profile.coordinates` | Optional pair such as `{"lat":12.97,"lng":77.59}`. Both numbers must be present and in range. |
| `profile.budget` | Optional inclusive limit in whole rupees. Search filters cannot loosen it. |
| `filters.restaurantName`, `filters.dishName` and `filters.cuisine` | Match names and cuisine using the same rules as browsing. |
| `filters.minRestaurantRating` and `filters.minDishRating` | Inclusive lower bounds, each from 0 through 5. |
| `filters.isOpen` | Search accepts only `true`. Omit to use the same open-only rule. |
| `filters.jainFriendly` | Optional Boolean matching the dish flag. The profile diet still applies. |
| `filters.excludeAllergens` | Adds exclusions to the profile's list. |
| `filters.minSpiceLevel` and `filters.maxSpiceLevel` | Inclusive integers from 0 through 5. Set both to the same value for an exact level. The example interprets “spicy” as 4–5. |
| `filters.quantity` | Positive whole number of portions of one dish. Defaults to one. |
| `filters.minPrice`, `filters.maxPrice` and `filters.priceBelow` | Minimum and maximum are inclusive. `priceBelow` excludes the limit. All apply to price times quantity. No extra charges are assumed. |
| `filters.maxEtaMinutes` | Inclusive upper limit on preparation plus travel time. A 30-minute estimate passes a limit of 30. |

These profile and filter fields apply to both HTTP and CLI search. Both accept an optional top-level `sortBy`. Only HTTP uses pagination. Unknown fields, unsupported labels and invalid ranges produce validation errors.

### How delivery time works

With valid coordinates, `locationSource` is `user`. Otherwise a city-only profile gets `city`. The fallback point uses the mean latitude and mean longitude of **all** v1 restaurants in the city, including closed ones. This keeps the destination fixed when changing search filters. Incomplete or invalid coordinates produce an error.

The service uses the Haversine formula to estimate distance in kilometres, assumes **20 km/h**, and rounds travel time up to the next whole minute. The calculation is `prep_minutes + ceil(distanceKm × 60 / 20)`. This is an estimate with no live traffic or road routing. Quantity changes the price only because v1 gives one preparation time per dish.

## How the code works

1. [src/catalogue.ts](src/catalogue.ts) reads UTF-8 text and parses JSON. The result starts as `unknown` because external files can contain invalid data. Zod checks each field and array length. `z.infer` turns the schemas into TypeScript types so the same definitions guide the compiler.
2. `validateCatalogue` uses a `Set`, a collection of distinct values, to detect duplicate IDs, count cities and check each dish's restaurant reference. String IDs keep their prefixes and leading zeros. Prices in rupees and preparation times in minutes must be positive whole numbers. Spice levels are integers from 0 through 5. Although the supplied README lists 1–5, v1 contains 430 dishes at level 0.
3. [src/validate-dataset.ts](src/validate-dataset.ts) runs the loader, prints counts and sets a nonzero exit code on failure. This tells npm when to stop.
4. [src/policy.ts](src/policy.ts) takes a validated dish and profile. It compares the two allergen lists first. Any overlap returns `allowed: false` with the reason `allergen` and the matching labels. Otherwise, it checks the diet and returns either an approval or a rejection with reason `diet`.
5. [src/search-menu.ts](src/search-menu.ts) reads one JSON request from standard input. `loadMenu()` reads only the restaurant and dish files. The separate full dataset validator checks the shape of `expect` and discards it.
6. [src/services/search.ts](src/services/search.ts) checks each dish using the profile, [price rules](src/services/pricing.ts) and [delivery estimate](src/services/delivery.ts). It groups matching dishes by restaurant ID. [Search tests](tests/search.test.ts) cover combined restrictions, coordinate fallback, boundaries and evaluation data isolation.

### Diet rules

These are the Phase 1 interpretations. A declared allergen conflict always blocks a dish.

| Profile diet | Eligible dishes before allergen checks |
| --- | --- |
| `veg` | Only `veg` |
| `nonveg` | `veg`, `egg` and `nonveg` |
| `jain` | Only `veg` with `jain_friendly` set to `true` |
| `eggetarian` | `veg` and `egg` |

The seven v1 labels are `dairy`, `egg`, `gluten`, `peanut`, `shellfish`, `soy` and `tree_nut`. Matching uses exact labels. Missing arrays and unknown labels fail catalogue validation. Eligibility depends on the supplied labels and cannot establish ingredient completeness or kitchen cross-contact.

**Example.** Dish `D0052` is Kung Pao Chicken. Its listed allergens are `peanut` and `soy`. For a vegetarian profile avoiding peanuts, the result is `{ allowed: false, reason: "allergen", conflicts: ["peanut"] }`. If the same profile has no restrictions beyond diet, the result changes to `{ allowed: false, reason: "diet" }`. The code uses the dish fields for both decisions.

[Catalogue tests](tests/catalogue.test.ts) compare every loaded ID with the original JSON and simulate bad records in memory. [Policy tests](tests/policy.test.ts) cover the four diet rules, each allergen, multiple conflicts and a nonmatching restriction. The test runner executes TypeScript through `tsx`. The separate compiler check catches type errors.

## Technology and implementation status

| Area | Implemented | Planned |
| --- | --- | --- |
| Catalogue and rules | PostgreSQL, Prisma ORM 7, JSON adapter, TypeScript, Zod and deterministic policy | Live availability updates and restaurant incidents |
| Developer tools | npm, Node's test runner, `tsx`, Supertest | End-to-end intent evaluation |
| User interface | Command-line validation | React, TypeScript, Vite, Tailwind CSS |
| Backend | Express 5, Helmet, CORS, dotenv, selectable repositories, readiness, search, pricing and delivery | Cart, orders and Server-Sent Events |
| Identity | Argon2id, cookie sessions, profiles, evaluation tokens and personal bearer tokens | Account recovery, token retention jobs and shared rate limiting |
| Model integration | None | Official MCP TypeScript SDK and an LLM with tool calling |

Catalogue operations remain read-only. The future Genie agent and external AI assistants will use the same MCP tools. The `/mcp` server is still planned. See [ARCHITECTURE.md](ARCHITECTURE.md) for the design and trade-offs.

## AI usage log

| Date | Tool | Contribution | Verification |
| --- | --- | --- | --- |
| 2026-12-22 | OpenAI Codex | Inspected the repository and dataset, drafted the TypeScript foundation, validation rules, tests and documentation, and ran local checks. | Type checking, dataset validation, automated tests and comparison of file checksums. |
| 2026-12-22 | OpenAI Codex | Added Phase 2 menu search, delivery and pricing services, isolated evaluation data, and wrote tests and usage examples. | Ran the combined search from PowerShell and the full check suite. |
| 2026-12-22 | OpenAI Codex | Implemented Phase 2B Express routes, configuration, repository, middleware, search extensions, tests and documentation. | Ran all 59 tests, compiled the server and exercised development and production endpoints with PowerShell. |
| 2026-12-23 | OpenAI Codex | Added Prisma 7, catalogue migration, transactional seeding, database verification, PostgreSQL repository, readiness and parity tests. | Verified 61 isolated tests and 8 database tests with PostgreSQL 17 locally. Verified a clean build and production startup without dataset files. Neon DNS blocked the remote run. |
| 2026-12-23 | OpenAI Codex | Added Phase 4 migration, Argon2id authentication, profiles, evaluation and personal tokens, authenticated search, tests and documentation. Reused a loopback connection after intermittent Windows socket resets. | Verified 69 isolated tests, 20 PostgreSQL tests and 19 compiled HTTP requests on an isolated PostgreSQL 17 instance. Prisma reported no schema difference. The configured Neon host did not resolve from this environment, so its Phase 4 migration remains pending. |

The developer supplied the scope, stack and constraints. Restaurant descriptions are untrusted text. The policy never reads descriptions, user request text or expected evaluation outcomes. No model is called at runtime.
