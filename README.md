# Twiggy Genie

A solo project for the India AI Open, AI Engineer Round 2 competition. The goal is a conversational food-ordering assistant that can search menus and respect a user's dietary restrictions.

**Phase 3 adds PostgreSQL persistence through Prisma ORM 7.** The read-only Express API uses PostgreSQL by default. An explicit JSON mode keeps local development and isolated tests independent of a database. Both modes share the same TypeScript search, pricing, delivery and dietary rules.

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

After confirming the target and reviewing the SQL under `prisma/migrations`, apply the migration and import the catalogue.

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
| `npm run test:db` | Run eight tests against a migrated, seeded test database or Neon test branch. These require local menu JSON for comparison. The insert replay is always rolled back. |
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
| `npm test` | Runs 14 catalogue, 13 policy, 11 service, 21 Supertest API and 2 readiness tests. |
| `npm run build` | Compiles the production JavaScript without test files. |
| `npm run check` | Runs the four commands above in order. Stops on the first failure. |
| `npm run dev` | Starts the Express API with automatic restarts on source changes. |
| `npm start` | Starts the compiled server after a build. |

A successful isolated check reports **120 restaurants, 6 cities, 3,000 dishes, 40 sample intents and 61 passing tests**. The separate database suite covers eight more cases. Running conversations against sample intents remains future work.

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

Validation errors can include `error.issues` with field paths and issue codes. Requests are logged by method, route template, status and elapsed time. Logs omit user input, headers and credentials. Helmet sets response headers. CORS controls browser access. The routes are public and have no authentication.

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
| Backend | Express 5, Helmet, CORS, dotenv, selectable repositories, readiness, search, pricing and delivery | Cart, orders, authentication and Server-Sent Events |
| Model integration | None | Official MCP TypeScript SDK and an LLM with tool calling |

The API is read-only. The future Genie agent and external AI assistants will use the same MCP tools to reach these endpoints. See [ARCHITECTURE.md](ARCHITECTURE.md) for the design and trade-offs.

## AI usage log

| Date | Tool | Contribution | Verification |
| --- | --- | --- | --- |
| 2026-12-22 | OpenAI Codex | Inspected the repository and dataset, drafted the TypeScript foundation, validation rules, tests and documentation, and ran local checks. | Type checking, dataset validation, automated tests and comparison of file checksums. |
| 2026-12-22 | OpenAI Codex | Added Phase 2 menu search, delivery and pricing services, isolated evaluation data, and wrote tests and usage examples. | Ran the combined search from PowerShell and the full check suite. |
| 2026-12-22 | OpenAI Codex | Implemented Phase 2B Express routes, configuration, repository, middleware, search extensions, tests and documentation. | Ran all 59 tests, compiled the server and exercised development and production endpoints with PowerShell. |
| 2026-12-23 | OpenAI Codex | Added Prisma 7, catalogue migration, transactional seeding, database verification, PostgreSQL repository, readiness and parity tests. | Verified 61 isolated tests and 8 database tests with PostgreSQL 17 locally. Verified a clean build and production startup without dataset files. Neon DNS blocked the remote run. |

The developer supplied the scope, stack and constraints. Restaurant descriptions are untrusted text. The policy never reads descriptions, user request text or expected evaluation outcomes. No model is called at runtime.
