# Twiggy Genie

**A food-ordering assistant for the India AI Open · AI Engineer Round 2**

[Open the live demo](https://twiggy-genie-wkoc.onrender.com/) · [System design](ARCHITECTURE.md) · [MCP contracts](REFERENCE.md#tool-contracts) · [API and setup reference](REFERENCE.md#commerce-api) · [AI usage log](#ai-usage-log)

Ask for a highly rated lunch under ₹500. Change your mind about speed. Open an external MCP client and review the same cart. Twiggy Genie uses one ordering service for all three steps, so switching interfaces keeps the same spending limits and dietary checks when you use credentials for the same account.

**120 restaurants · 3,000 dishes · 6 cities · 8 MCP tools**

All purchases, payments and delivery events are simulated. Allergen checks use the supplied labels. Kitchen cross-contact and unlisted ingredients are unknown.

## Try it in two minutes

**Test login** — Open [Quick demo](https://twiggy-genie-wkoc.onrender.com/) in a fresh browser window. Choose Hyderabad, nonveg and ₹500. No password or API key is needed. Use **Create account** for history across visits. Each demo creates an isolated profile. The free host can take a moment to wake up.

| Try this | What to look for |
| --- | --- |
| “I’m bored of eating biryani every day. What else would you recommend?” | Genie skips biryani variants and picks one alternative. Follow with “Which would you personally choose and why?” |
| Open **Pick for me** under Genie. Choose **Hearty**, **Lowest price** and slide **Extra wait** from 0 to 10 minutes. | Compare one pick with the fastest eligible meal. Skip a dish family to try again. Only **Add** changes the cart. |
| “It's lunch time. I want something good for lunch with high rating under 500 rupees.” | Recommendations ranked by dish rating. The strict limit is ₹499. |
| Choose **Fastest** or **Lowest price** below the results. | A new search keeps the same constraints. Stale selection buttons expire. |
| “How does pulao differ from biryani?” | With an available AI provider, Food guide gives a general explanation. **Behind this answer** shows the route. |
| “Chicken biryani for two under ₹500” | Compare the total for both portions. Select a result, then **Split bill → Apply split**. |
| **Review order** | Compare the ETA with a deadline. Only the exact amount button can approve a simulated browser purchase. |
| **Previous orders → Check today’s price** | Compare the saved receipt with the current menu. **Try something new** skips recent dish variants. |

For a safety demonstration, switch to a fresh Bengaluru vegetarian demo, exclude peanut, and ask for chicken. Next try “spicy vegetarian under ₹300 within 30 minutes, no peanuts”. The same dish has to satisfy every constraint.

## Architecture

[![Browser and external assistants use the same MCP ordering tools and PostgreSQL checks](docs/architecture.svg)](docs/architecture.svg)

- **Language** — Gemini can interpret an eligible question, with Groq available for fallback. A model can propose a search or a read-only response. The server owns the prices, restrictions, order IDs and approvals.
- **Commerce** — A rejected preview preserves a tighter spending cap. Cart changes invalidate old confirmations. Above ₹2,000, placement requires a separate second approval.
- **Persistence** — PostgreSQL stores accounts, carts, orders and events. Conversation state lives in memory. A process restart can reset a discussion while the account's order history remains available.

Read the [data model](ARCHITECTURE.md#data-model), [checkout sequence](ARCHITECTURE.md#checkout-sequence) and [trade-offs](ARCHITECTURE.md#engineering-trade-offs).

## Connect an MCP client

Use Streamable HTTP at `https://twiggy-genie-wkoc.onrender.com/mcp`. Send `Authorization: Bearer <token>` with every request. Get an isolated evaluator token in PowerShell without printing it.

```powershell
$base = "https://twiggy-genie-wkoc.onrender.com"
$profile = @{ city="Bengaluru"; diet="veg"; allergens=@("peanut"); budget=500 }
$session = Invoke-RestMethod -Method Post -Uri "$base/api/eval/token" -ContentType "application/json" -Body ($profile | ConvertTo-Json)
```

Use `$session.token` in the client's private bearer field. Never commit tokens. For a registered user's existing cart, use a personal MCP token from that account instead of creating a fresh evaluation profile.

| Task | Exact tool names |
| --- | --- |
| Find food | `search_restaurants`, `get_menu` |
| Build a cart | `add_to_cart`, `view_cart` |
| Review and approve | `preview_order`, `place_order` |
| After placement | `track_order`, `cancel_order` |

An external assistant must present the preview, wait for explicit consent and submit the current confirmation ID. The server enforces the confirmation protocol. It cannot observe a person's conversation in another client. See the [example requests](REFERENCE.md#example-tool-calls) and [official client demo](REFERENCE.md#official-client-demonstration).

## Run locally

Use Node.js 22.16 or newer, npm and an empty PostgreSQL database. Put the official `restaurants.json`, `dishes.json` and `intents.json` in `data/twiggy_genie_v1/`. The competition dataset is distributed separately. Only evaluation and validation use the sample intents.

```powershell
npm.cmd ci
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

Set `DATABASE_URL` and `DIRECT_URL` in the local [.env.example](.env.example) copy named `.env`. Both must point to the same database. Use the pooled connection for application traffic and the direct connection for migrations. Set `DATA_SOURCE=postgres`. For a **new empty database**, run the following in the project root.

```powershell
npm.cmd run db:generate
npm.cmd run db:deploy
npm.cmd run db:seed
npm.cmd run db:verify
npm.cmd run check
npm.cmd start
```

Open [localhost:3000](http://localhost:3000/). For development use `npm.cmd run dev`. For a pre-seeded host use `npm ci && npm run build` and `npm start`. Verify [readiness](https://twiggy-genie-wkoc.onrender.com/health/ready). Startup does not run migrations or seed data. See the [database reference](REFERENCE.md#neon-and-prisma-setup) before updating an existing installation.

### Optional AI and voice

Set `LLM_ENABLED=true` with `GEMINI_API_KEY`, `GROQ_API_KEY` or both on the server. Use the model names in [.env.example](.env.example). Restart after changes. The app remains usable with AI disabled. The default user allowance is four provider attempts per minute and 40 per day. A failover uses another attempt.

| Composer setting | What leaves the server |
| --- | --- |
| **AI · Food terms** | Selected words from the current request, food terms and a follow-up flag. Unfamiliar words can be omitted. |
| **AI · Full question** | A broader normalized version of this question. Numeric values and common restrictions are stripped. Omit personal information. |
| **Local only** | No chat-planning request to an AI provider. Voice features have separate controls. |

**Record voice** uses a microphone level meter and local playback. **Transcribe with Groq** sends a clip of up to 15 seconds to Groq when enabled. Review the draft before sending. Set `VOICE_ENABLED=false` to disable server transcription. Browser dictation may use a browser vendor's service.

## Feature status

| Area | Available today | Boundary |
| --- | --- | --- |
| Genie and Browse | English and Hinglish, typed filters, ranking, comparisons and swaps | Unclear restrictions require clarification. General AI explanations can be wrong. |
| Groups | Invite link, shared restrictions, individual picks, equal or by-dish shares | Host reviews the whole purchase. Splitting records estimates only. |
| Orders | Cart synchronization, tracking, cancellation, historical comparison | Accelerated simulator. Rescue exercises run separately. |
| AI Safety Lab | Interactive checks against the catalogue | The lab and offline Evals do not measure hidden judge tasks. |
| Evals | Saved scenarios, outcomes and failure replay | Rule-based and simulated runs use no external model calls. |

## Verification

Run `npm.cmd run check` for types, dataset validation, unit tests and production build. For integration tests, point **both** database URLs to a separately migrated, seeded loopback database ending in `_test`. Never use the live database. See [isolation instructions](REFERENCE.md#verification-commands).

```powershell
npm.cmd run test:db
npm.cmd run test:rehearsal
npm.cmd run eval:chat
npm.cmd run eval:simulated
```

| Local check | Observed result |
| --- | --- |
| Unit and API tests | 152 passed, including a seeded set of 96 prompt variations with a simulated planner |
| PostgreSQL integration | 126 passed, including 15 MCP rehearsal scenarios |
| Separate randomized rehearsal | 15/15 passed in a repeat run |
| Official sample prompts | 34/40 in each offline mode, zero scorer-detected violations |

The six incomplete cases were 5, 6, 15, 20, 29 and 34. Case 5 exceeded the configured profile budget. The other five produced no verified preview. A safe stop is still counted as a miss where the scorer expects a preview. The 96 variations test routing and constraint preservation with controlled model responses. They do not estimate live Gemini or Groq accuracy.

## AI usage log
| Date | Tool | Contribution | Verification |
| --- | --- | --- | --- |
| 2026-12-22 | OpenAI Codex | Inspected the repository and dataset, drafted the TypeScript foundation, validation rules, tests and documentation, and ran local checks. | Type checking, dataset validation, automated tests and comparison of file checksums. |
| 2026-12-22 | OpenAI Codex | Added Phase 2 menu search, delivery and pricing services, isolated evaluation data, and wrote tests and usage examples. | Ran the combined search from PowerShell and the full check suite. |
| 2026-12-22 | OpenAI Codex | Implemented Phase 2B Express routes, configuration, repository, middleware, search extensions, tests and documentation. | Ran all 59 tests, compiled the server and exercised development and production endpoints with PowerShell. |
| 2026-12-23 | OpenAI Codex | Added Prisma 7, catalogue migration, transactional seeding, database verification, PostgreSQL repository, readiness and parity tests. | Verified 61 isolated tests and 8 database tests with PostgreSQL 17 locally. Verified a clean build and production startup without dataset files. Neon DNS blocked the remote run. |
| 2026-12-23 | OpenAI Codex | Added Phase 4 migration, Argon2id authentication, profiles, evaluation and personal tokens, authenticated search, tests and documentation. Reused a loopback connection after intermittent Windows socket resets. | Verified 69 isolated tests, 20 PostgreSQL tests and 19 compiled HTTP requests on an isolated PostgreSQL 17 instance. Prisma reported no schema difference. The developer subsequently confirmed the two-migration Neon baseline. |
| 2026-12-23 | OpenAI Codex | Implemented Phase 5 carts, checkout, approval stages, order snapshots, timeline and cancellation. Resumed the interrupted review, tightened expiry and cancellation handling and added a PowerShell walkthrough. | 81 isolated and 46 local PostgreSQL tests passed. Verified production compilation, 42 HTTP checks and both walkthrough modes. Neon deployment remains a separate manual step. |
| 2026-12-23 | OpenAI Codex | Added Phase 6 stateless MCP, typed tools, real client tests, the approval demo and Inspector instructions. | Passed 81 isolated and 58 local PostgreSQL tests. Verified both compiled checkout paths and Inspector CLI list and search. GUI testing remains pending. |
| 2026-12-25 | OpenAI Codex | Implemented Phase 7 web ordering, plan validation, scoped MCP delegation, approval controls, SSE, evaluation and documentation. | 87 isolated and 68 PostgreSQL tests passed, Chrome desktop and mobile checks passed, 40 official prompts exercised locally. |
| 2026-12-25 | OpenAI Codex | Resumed Phase 7.1, reproduced the contraction bug, refined planning and recovery, built recommendation receipts and live tracking, added diagnostics and regression tests. | 95 isolated and 73 local PostgreSQL tests passed. Both Chrome layouts reached delivery. Original scorer remained at 34/40 with zero detected violations. |
| 2026-12-26 | OpenAI Codex | Completed optional Gemini and Groq planning, privacy checks, quota reservations, recovery, trace, opt-in CLI and evaluation comparison. | 191 tests passed. Chrome verified both layouts with intercepted responses. Both evaluations scored 34/40 with zero detected violations. No live model verification. |
| 2026-12-26 | OpenAI Codex | Replayed discovery and focus regressions, protected local searches, added per-message evidence and authenticated cart notifications. | 201 tests passed. Both offline runs scored 34/40. Chrome verified idle and focus counts, two layouts and cross-client updates. |
| 2026-12-26 | OpenAI Codex | Implemented Phase 8 trade-offs, filter receipts, what-if searches, cart savings and opt-in replacements in a separate workspace. | Tested against local data and isolated PostgreSQL. Verified desktop and mobile browser flows. |
| 2026-12-26 | OpenAI Codex | Implemented Phase 9 navigation, quick demo, restaurant filters, collaborative orders, safety checks, evaluation replay, expanded AI routing and the separate Rescue simulator. | Verified against local PostgreSQL, a simulated provider and Chromium. No live keys used. |
| 2026-12-26 | OpenAI Codex | Tested extra phrasings, group transfer after a concurrent edit, opt-in alternatives and six-city browsing. Refined request parsing and group messages. | 132 unit and 96 database tests passed locally. The original offline evaluations stayed at 34/40 with zero detected violations. |
| 2026-12-27 | OpenAI Codex | Implemented Phase 10 spending limits, group fixes, navigation, conversational follow-ups, meal planner, split estimates, browser voice controls and randomized MCP rehearsals. | Isolated PostgreSQL, Chromium and offline evaluations. 135 unit and 121 database tests passed. No live provider calls. |
| 2026-12-27 | OpenAI Codex | Phase 10.2 added consent-based audio transcription, share breakdowns and an arrival deadline check. | Local PostgreSQL, Chromium with test audio and a simulated transcript. Physical microphone and live transcription require a device check. |
| 2026-12-27 | OpenAI Codex | Phase 10.3 added order lookup, price comparisons, fresh picks and conversational mealtime searches. | Regression tests cover meal parsing, cancellation and recommendation rotation. |
| 2026-12-27 | OpenAI Codex | Phase 10.4 traced an over-specific lunch search, added structured question routing, a general food guide, ranking controls, documentation and architecture artwork. | Local PostgreSQL, simulated provider responses, browser checks and offline samples. No live model accuracy claim. |
| 2026-12-27 | OpenAI Codex | Phase 10.5 added Pick for me, a shared ranking function, food skips and contextual follow-ups. | Local PostgreSQL and Chromium with a simulated provider. Tested meal preferences, strict price limits and allergens. |
