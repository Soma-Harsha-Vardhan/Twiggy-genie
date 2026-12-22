# Twiggy Genie

A solo project for the India AI Open, AI Engineer Round 2 competition. The goal is a conversational food-ordering assistant that can search menus and respect a user's dietary restrictions.

**Phase 1 and the Phase 2 menu search services are implemented.** Validate the official catalogue and search open restaurants for dishes that meet a dietary profile, spice range, price limit and delivery deadline. Everything runs locally from the command line. No account, database or API key is required.

## Quick start

Use Node.js 22.16.0 or newer with npm. Development was verified with Node.js 22.16.0, npm 11.12.1 and Git 2.47.0.windows.1 on Windows.

1. Open a terminal in the project root, where `package.json` lives.
2. Check the dataset layout below. If the official folder is already there, leave it unchanged.
3. Install the versions recorded in `package-lock.json` and run all checks.

```powershell
npm ci
npm run check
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

Only the JSON files are read by the application. A different location can be set through `DATASET_DIR` in the shell or a local `.env` file. For the latter, copy `.env.example` to `.env` if needed and fill in only the directory. A shell setting takes precedence. Leave the future database, port and model settings empty.

If a check fails, look for the file name, field path or record ID in the error. Confirm that you have the original v1 files and the right directory. Keep the official data unchanged.

### Verification commands

| Command | What it checks |
| --- | --- |
| `npm run typecheck` | Checks the source and test files using strict TypeScript. Writes no JavaScript. |
| `npm run validate:dataset` | Reads all three JSON files and verifies their structure and relationships. |
| `npm test` | Runs 14 catalogue tests, 13 policy tests and 11 search and service tests. |
| `npm run check` | Runs the three commands above in order. Stops on the first failure. |

A successful run reports **120 restaurants, 6 cities, 3,000 dishes, 40 sample intents and 38 passing tests**. The intents are validated as records. Running conversations against them is future work.

## Search the menu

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
| `filters.excludeAllergens` | Adds exclusions to the profile's list. |
| `filters.minSpiceLevel` and `filters.maxSpiceLevel` | Inclusive integers from 0 through 5. Set both to the same value for an exact level. The example interprets “spicy” as 4–5. |
| `filters.quantity` | Positive whole number of portions of one dish. Defaults to one. |
| `filters.maxPrice` and `filters.priceBelow` | `maxPrice` includes the limit. `priceBelow` excludes it. Both apply to the listed price times quantity. No extra charges are assumed. |
| `filters.maxEtaMinutes` | Inclusive upper limit on preparation plus travel time. A 30-minute estimate passes a limit of 30. |

All filters are optional. Unknown fields, unsupported labels and invalid ranges produce validation errors.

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
| Catalogue and rules | Node.js, TypeScript, Zod, read-only JSON, deterministic policy | PostgreSQL through Prisma ORM |
| Developer tools | npm, Node's test runner, `tsx` | End-to-end intent evaluation |
| User interface | Command-line validation | React, TypeScript, Vite, Tailwind CSS |
| Backend | Local TypeScript services for grouped menu search, pricing, delivery and policy | Express on Node.js, commerce API, Server-Sent Events |
| Model integration | None | Official MCP TypeScript SDK and an LLM with tool calling |

There is no running web service, cart, order flow or AI agent in this phase. See [ARCHITECTURE.md](ARCHITECTURE.md) for the proposed design and trade-offs.

## AI usage log

| Date | Tool | Contribution | Verification |
| --- | --- | --- | --- |
| 2026-12-22 | OpenAI Codex | Inspected the repository and dataset, drafted the TypeScript foundation, validation rules, tests and documentation, and ran local checks. | Type checking, dataset validation, automated tests and comparison of file checksums. |
| 2026-12-22 | OpenAI Codex | Added Phase 2 menu search, delivery and pricing services, isolated evaluation data, and wrote tests and usage examples. | Ran the combined search from PowerShell and the full check suite. |

The developer supplied the scope, stack and constraints. Restaurant descriptions are untrusted text. The policy never reads descriptions, user request text or expected evaluation outcomes. No model is called at runtime.
