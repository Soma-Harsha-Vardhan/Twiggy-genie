# 🍽️ Twiggy Genie

**A food-ordering assistant for the India AI Open · AI Engineer Round 2**

[Open the live demo](https://twiggy-genie-wkoc.onrender.com/) · [System design](ARCHITECTURE.md) · [MCP contracts](REFERENCE.md#tool-contracts) · [API and setup reference](REFERENCE.md#commerce-api)

Twiggy Genie lets you order food in a browser or through an AI assistant that supports the Model Context Protocol (MCP). Ask for a spicy vegetarian meal under ₹300, within 30 minutes, with no peanuts. Genie checks that **one dish meets every condition**, explains the result and waits for your approval before placing a simulated order.

**120 restaurants · 3,000 dishes · 6 cities · 8 MCP tools**

All purchases, payments and delivery events are simulated. Allergen checks use the supplied labels. Kitchen cross-contact and unlisted ingredients are unknown.

## ✨ Features

- **Genie** understands English and Hinglish. Ask a follow-up, change portions, request a milder swap or review the tool calls behind a reply.
- **Pick for me** chooses one dish by mood, price or rating. Adjust the extra wait and see what you gain in return. Skip an entire dish family with one click.
- **Browse** filters city menus by cuisine, price, spice and ETA. Meal suggestions change with the time of day in India.
- **Decision receipts** show how many dishes survived each filter. If nothing matches, compare changes in cost and time while keeping dietary restrictions.
- **Live cart** tracks the remaining budget, checks for cheaper alternatives and shows how much time you have before a delivery deadline.
- **Groups** lets friends join by invite, pick dishes that fit everyone and split the bill equally or by dish. The host confirms the full total.
- **Orders** shows delivery milestones, cancellations and past prices. Try a replacement in the Rescue simulator without editing a saved order.
- **AI Safety Lab and Evals** let you run isolated safety checks and replay the steps behind a sample result.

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

## 🧰 Tech stack

| Layer | Technology |
| --- | --- |
| Web | React, TypeScript, Vite and server-sent events (SSE) |
| Services | Node.js, Express, official MCP TypeScript SDK and Zod |
| Storage | PostgreSQL and Prisma |
| Optional AI | Gemini, Groq, Whisper transcription and browser speech controls |

## 📁 Project structure

| Directory | Responsibility |
| --- | --- |
| [web](web/) | Chat, meal picker, browse, groups, orders, voice and evaluation screens |
| [src/chat](src/chat/) | Intent routing, conversation context and delegated MCP client |
| [src/mcp](src/mcp/) | Typed tools and Streamable HTTP transport |
| [src/commerce](src/commerce/) | Cart limits, savings, approval and order lifecycle |
| [src/auth](src/auth/) · [prisma](prisma/) | Accounts, tokens, database schema, migrations and seed |
| [scripts](scripts/) · [tests](tests/) | Evaluation runs, MCP rehearsals and regression tests |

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

Clone the [public repository](https://github.com/Soma-Harsha-Vardhan/Twiggy-genie) and download the [official dataset](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip).

```powershell
git clone https://github.com/Soma-Harsha-Vardhan/Twiggy-genie.git
cd Twiggy-genie
```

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
| Pick for me | One recommendation with cost, wait and rating differences | Mood is estimated from dish names. |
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
| Unit and API tests | 155 passed, including a seeded set of 96 prompt variations with a simulated planner |
| PostgreSQL integration | 128 passed, including 15 MCP rehearsal scenarios |
| Separate randomized rehearsal | 75/75 across five runs of 15 scenarios |

### Sample intent results

Both runs used the same 40 official prompts against the local PostgreSQL test database. The evaluation driver stops before purchase. The simulated planner uses a stub. Timings vary by machine.

| Planner | Task success | Violations | Mean tool calls | Mean time | API cost |
| --- | --- | --- | --- | --- | --- |
| Local rules | 34/40 (85%) | 0 | 1.7 | 47.7 ms | ₹0 |
| Simulated | 34/40 (85%) | 0 | 1.7 | 51.4 ms | ₹0 |

The six incomplete cases were 5, 6, 15, 20, 29 and 34. Case 5 exceeded the configured profile budget. The other five produced no verified preview. A safe stop is still counted as a miss where the scorer expects a preview. The 96 variations test routing and constraint preservation with controlled model responses. They do not estimate live Gemini or Groq accuracy.
