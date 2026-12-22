# Twiggy Genie

A solo project for the India AI Open, AI Engineer Round 2 competition. The goal is a conversational food-ordering assistant that can search menus and respect a user's dietary restrictions.

**Phase 1 is complete.** You can validate the official catalogue and check whether a dish fits a dietary profile. Everything runs locally from the command line. No account, database or API key is required.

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
| `npm test` | Runs 14 catalogue tests and 13 policy tests against real v1 data. |
| `npm run check` | Runs the three commands above in order. Stops on the first failure. |

A successful run reports **120 restaurants, 6 cities, 3,000 dishes, 40 sample intents and 27 passing tests**. The intents are validated as records. Running conversations against them is future work.

## How the code works

1. [src/catalogue.ts](src/catalogue.ts) reads UTF-8 text and parses JSON. The result starts as `unknown` because external files can contain invalid data. Zod checks each field and array length. `z.infer` turns the schemas into TypeScript types so the same definitions guide the compiler.
2. `validateCatalogue` uses a `Set`, a collection of distinct values, to detect duplicate IDs, count cities and check each dish's restaurant reference. String IDs keep their prefixes and leading zeros. Prices in rupees and preparation times in minutes must be positive whole numbers. Spice levels are integers from 0 through 5. Although the supplied README lists 1–5, v1 contains 430 dishes at level 0.
3. [src/validate-dataset.ts](src/validate-dataset.ts) runs the loader, prints counts and sets a nonzero exit code on failure. This tells npm when to stop.
4. [src/policy.ts](src/policy.ts) takes a validated dish and profile. It compares the two allergen lists first. Any overlap returns `allowed: false` with the reason `allergen` and the matching labels. Otherwise, it checks the diet and returns either an approval or a rejection with reason `diet`.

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

| Area | Implemented in Phase 1 | Planned |
| --- | --- | --- |
| Catalogue and rules | Node.js, TypeScript, Zod, read-only JSON, deterministic policy | PostgreSQL through Prisma ORM |
| Developer tools | npm, Node's test runner, `tsx` | End-to-end intent evaluation |
| User interface | Command-line validation | React, TypeScript, Vite, Tailwind CSS |
| Backend | Local TypeScript functions | Express on Node.js, commerce API, Server-Sent Events |
| Model integration | None | Official MCP TypeScript SDK and an LLM with tool calling |

There is no running web service, cart, order flow or AI agent in this phase. See [ARCHITECTURE.md](ARCHITECTURE.md) for the proposed design and trade-offs.

## AI usage log

| Date | Tool | Contribution | Verification |
| --- | --- | --- | --- |
| 2026-12-22 | OpenAI Codex | Inspected the repository and dataset, drafted the TypeScript foundation, validation rules, tests and documentation, and ran local checks. | Type checking, dataset validation, automated tests and comparison of file checksums. |

The developer supplied the scope, stack and constraints. Restaurant descriptions are untrusted text. The policy never reads descriptions, user request text or expected evaluation outcomes. No model is called at runtime.
