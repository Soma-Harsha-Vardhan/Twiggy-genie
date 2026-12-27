# Twiggy Genie

A solo project for the India AI Open, AI Engineer Round 2 competition. The goal is a conversational food-ordering assistant that can search menus and respect a user's dietary restrictions.

**Phase 7 adds a browser ordering assistant.** React and Express share one origin. The assistant calls the same [eight authenticated MCP tools](#phase-6-mcp-server) as external clients. Ordering is simulated. The deterministic planner uses no model, API key, paid hosting or external service. PostgreSQL is required for accounts, chat, MCP and checkout. JSON mode supports public catalogue browsing and search only.

## Phase 10.3 · Previous orders and new suggestions

- **Previous orders** or “show my previous orders” opens this account's receipts across cities, including cancellations. Quick demo profiles are temporary. Use the same registered account and site across visits.
- **Check today’s price** compares each historical line with the current menu and cart limits. Add a line explicitly and review the new total before checkout.
- **Try something new** skips recent dish names and portion variants. Use **Show different picks** to explore further. Completing or cancelling an order retires the full tracker. The next request clears the summary.

## Phase 10.2 · Voice notes, shared totals and delivery time

- **Record voice** works separately from browser dictation. Click **Start recording**, speak, check the input meter and stop within 15 seconds. **Play back** runs locally. **Transcribe with Groq** sends the clip through this server to Groq for transcription. Check the draft and press Send yourself. Closing the panel discards the local recording. Avoid including personal information. The older Dictate option uses your browser's speech service.
- For server transcription, use HTTPS or localhost, a signed-in session, `LLM_ENABLED=true` and a server-side `GROQ_API_KEY` with speech access. Set `VOICE_ENABLED=false` to disable audio uploads. Usage may incur provider charges. No audio is stored by the application. If the meter stays flat, check site permissions, your system input device and the hardware mute switch.
- **Split bill → Apply split** shows your share and everyone else's combined amount in the cart and review. The full order still needs approval and must fit the budget. A new cart revision or page reload discards this tab's split. **Copy breakdown** copies an itemized text summary without the invitation code or credentials.
- **Groups** lets each member compare their pick with an equal share. Once everyone chooses, the host can select **By dish** or **Equally**, then **Use on transfer** and move the food to the cart. Guests see their share at transfer. Later personal edits do not revise that snapshot. No payments are collected.
- Open **Will it arrive in time?** on the review card to compare estimated delivery with your next deadline in Indian time. This advisory check never authorizes an order or changes your delivery limits.

## Phase 10 · Try these first

- **Genie** opens with a meal planner. Switch between breakfast, lunch, snacks, dinner and late night or let India time pick the window. Set portions and a time limit to compare speed, total price and rating across distinct dishes. Adding a timed pick applies its delivery limit to the cart.
- **Chat** understands “something spiciy under ₹300”, “What's this dish?”, “compare these”, “tell me about the second one” and “how much can I still spend?”. A small spelling dictionary covers familiar food terms. Unknown exclusions need clarification. Ask “Whats this” after cancelling to see the latest tracked order. Supported browsers can dictate into an empty draft or read a reply aloud. Browser speech services may process audio online. Review and send the draft yourself.
- **Cart** can estimate an equal split for 2–12 people. Any extra rupees go to the first shares. A tighter spending limit now survives even a rejected preview. Clear the cart to start over with the profile budget. Checkout still needs explicit approval.
- **Groups** uses current member preferences and the host budget while people choose. An incompatible pick can disappear after a profile change. After transfer, keep the room open to see the order status. The room stops following the cart if the host changes the transferred version before purchase. Rooms expire after one hour or on server restart.
- **AI Safety Lab** is a separate navigation item. Run individual checks or shuffle all 15. **Evals** still shows the original offline scores. The Lab and the MCP rehearsal below are developer tests. The competition's private cases are unknown.

### Reproduce the MCP rehearsal

No new database migration, dependency or provider key is needed for this upgrade. Build with `npm run check`. Use the existing isolated PostgreSQL setup below with the official menu, a seeded loopback database ending in `_test` and model calls disabled. The database runner serializes files because rollback fixtures temporarily lock shared menu rows. Individual concurrency scenarios still issue parallel requests. The SDK suite creates synthetic accounts and can commit simulated orders. Check for 15 passes and zero skips. A skipped run is inconclusive.

```powershell
npm.cmd run test:db
npm.cmd run test:rehearsal
$env:TWIGGY_SEED = '1230167550'
npm.cmd run test:rehearsal
Remove-Item Env:TWIGGY_SEED
```

The rehearsal uses the MCP SDK over HTTP. It shuffles 15 cases and varies eligible menu samples while keeping exact budget and approval boundaries reproducible. With seed 1230167550, Phase 9 passed 14/15. The retry after a rejected ₹300 limit failed. Phase 10 passed 15/15 for seeds 1230167550, 781223, 643177, 270012 and 42. The 40-prompt evaluation remains independent.

## Phase 9 · Try the dashboard

Open the app in a fresh browser. The **Evaluation report** on the login page shows saved offline results without sign-in. Choose **Quick demo** to enter without a password. Refreshing discards the tab's token. Use a registered account for history across sessions. Everything here is simulated.

| Area | Walkthrough |
| --- | --- |
| Genie | Try “Spicy under ₹300 in 30 minutes, no peanuts”. Expand **How I filtered 500 dishes** for the count after each condition. **Behind this answer** shows the latest foreground tool calls and planning details when present. |
| Browse | See all 20 restaurants in the profile city, including closed venues. Switch cities in your profile. The six cities cover 120 kitchens. Menu cards only list dishes within the saved diet, exclusions and budget. Filter by name, cuisine, maximum price, arrival time or spice. Price, time and spice constraints persist in the cart. Existing limits can still block an addition. |
| Groups | Use two browser windows with distinct demo profiles in the same city. In Bengaluru try vegetarian, no peanuts and ₹900 for the host. Create a room, copy its link into the second window and join. Choose one dish per person, then save both picks. The host moves them to an empty cart and reviews the exact total. No automatic checkout. |
| Orders | Open an existing order timeline for live tracking or early cancellation. The **Rescue simulator** is an independent rehearsal for unavailable dishes, kitchen delays, rider reassignment, missed deadlines and restaurant rejection. It uses eligible menu items under a sample price and deadline. No saved orders change. Persisted incident handling remains future work. |
| Evals | Compare both offline modes, select a case and step through its recorded tool outcomes. |
| AI Safety Lab | Run 15 checks with temporary test profiles. |

**Evaluation scope.** The original scorer counts 34 of 40 completed in both modes, 17 verified previews, 11 expected refusals and 6 clarifications. It detected zero violations. The remaining 6 received no exact match. Cases 5, 15 and 29 lack a matching dish, 6 lacks a venue and 20 and 34 lack a cuisine. Case 5 also cannot reach a second confirmation with its ₹400 budget. The dashboard preserves the misses. The two description checks test the MCP output field projection only. Other lab checks use disposable identities and verify the cart and order count within a rolled-back transaction.

**Additional Phase 9 tests.** Run `npm run build` and then `node scripts/qa-recovery.mjs` from the repository root with the supplied dataset and an explicitly configured, disposable, seeded PostgreSQL `DATABASE_URL` on 127.0.0.1 ending in `_test` without query parameters. This creates synthetic profiles and carts, disables model calls, stops at review and writes `.cache/twiggy-qa.json`. Add `--quick` to skip the 192 browse profiles and four rounds of six concurrent users. The full run checks dish IDs, menu labels, quantities, prices and city isolation.

The 24 focused phrasing checks improved from 12 to 24 verified previews after the parser change. This is a regression set for three requests. In a separate diagnostic, four of the six original misses reached review after a user explicitly allowed other options and selected one. Substitutions can change the dish or cuisine. Neither diagnostic changes the 34/40 result.

**Rebuild the report** in an isolated, seeded loopback PostgreSQL database ending in `_test` using the local verification setup below. Run `npm run eval:chat -- --snapshot` followed by `npm run eval:simulated -- --snapshot` and `npm run build`. These write display-only TypeScript fixtures to `web/run-*.ts`. They do not run on page load or contact paid providers. The simulated planner uses a fixture. No raw prompts, account data, API keys or confirmation IDs are exported.

**Planning.** With configured adapters the browser defaults to **Prefer AI** for eligible short and complex food searches. Switch to **Auto routing** for the earlier complexity filter. Both modes preserve the vocabulary checks, provider quotas and local enforcement. With `LLM_ENABLED=false` there are no external calls. For the hosted app use `LLM_ENABLED=true` and a valid server-side provider key. Optional model overrides must match the supported models. Omit the overrides to use defaults. The deployment needs a new build and no migration or seed.

## Phase 8 · Search trade-offs, decision receipts and cart savings

All three features use the existing eight MCP tools and the shared catalogue. They require no new API key, migration, seed or paid service. A new application build is required.

### Walkthrough with simulated orders

1. Start with an empty cart in Bengaluru, vegetarian, excluding peanut, ₹300 profile budget and default coordinates. Send **Find something spicy, vegetarian, without peanuts, under ₹250 within 30 minutes.** A strict ₹250 threshold permits ₹249. The two closest changes are eight more minutes for ₹114 Pav Bhaji or ₹23 more in the request cap for ₹272 Mysore Masala Dosa. **Search with this change** runs a fresh search. It does not add an item or loosen a saved restriction.
2. Search for **Spicy under ₹300 in 30 minutes, no peanuts**. Open **How I filtered 500 dishes**. Of 500 Bengaluru dishes, 450 are at open restaurants, 358 pass the diet, 291 remain after exclusions, 43 meet the spice level, 22 meet the price and four meet the deadline. Expand the restaurant breakdown, ask **Why did you recommend this?** or try **What if I can wait another 10 minutes?**. **Why this dish?** shows the preparation and travel split. Menu labels cannot guarantee the absence of cross-contact.
3. In a separate test profile use Pune, vegetarian, ₹500 and no exclusions. Search **Jeera Rice from Dosa House 41** and add the ₹228 listing. Search **Chole Bhature from Dosa House 41** and choose the ₹343 listing. The original addition exceeds the budget. Genie offers a ₹228 listing, shows the rating change from 4.7 to 4.5 and prep change from 15 to 20 minutes. The original cart stays at ₹228 until you select **Add with savings**. That action changes the cart to ₹456. Checkout still requires a fresh review and approval.
4. To test an existing cart instead, use a separate ₹600 test profile in Pune and add the two original listings. Select **Check cart savings** or send **Optimise my cart**. Compare the ₹571 and ₹456 totals. Select **Keep original** to decline.

### Reproduce the checks

Use the isolated database instructions below for database tests and both evaluations. The catalogue and type checks use local files. Keep the official dataset outside Git.

```powershell
npm.cmd run check
npm.cmd run test:db
npm.cmd run eval:chat
npm.cmd run eval:simulated
```

The isolated Phase 8 run passed 128 local tests and 84 PostgreSQL tests, including the MCP tests. Both evaluations retained 34/40, 1.7 tool calls per case and zero detected policy violations. The six previously unavailable cases remain unresolved. No live model was called. Chromium checks at 1360×920 and 390×844 covered trade-offs, receipts, what-if searches, the blocked addition and applying the proposed savings. This run used Node 24 and an isolated PostgreSQL instance. The existing Render service uses Node 22.16.0.

## Phase 7.2 optional search planning

**Local rules are the default.** The browser and all eight MCP tools work without a model. With explicit opt-in, Gemini can interpret complex food search language and Groq can handle a permitted request when Gemini is unavailable. No new package, migration or reseed is required. Prisma stays at 7.10.1.

### Windows restart and verification

Open Windows PowerShell in the repository root. The commands below reuse the previously seeded test cluster on the original Windows account. They require the existing local binaries, cluster and Windows-protected password. If those temporary files are unavailable, use the [portable isolated setup](#terminal-1--isolated-application) with a separate seeded loopback database ending in `_test`. Never substitute a cloud URL for automated tests.

```powershell
$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:TEMP 'twiggy-phase7-pg-local'
$bin = Join-Path $env:TEMP 'twiggy-phase3-pg-local\node_modules\@embedded-postgres\windows-x64\native\bin'
& "$bin\pg_ctl.exe" -D "$dir\cluster" status *> $null
if ($LASTEXITCODE -ne 0) {
  & "$bin\pg_ctl.exe" -D "$dir\cluster" -l "$dir\phase7.log" -o "-h 127.0.0.1 -p 49373" -w start
  if ($LASTEXITCODE) { throw 'Isolated PostgreSQL unavailable' }
}
$secure = (Get-Content -Raw "$dir\local.enc").Trim() | ConvertTo-SecureString
$builder = [System.UriBuilder]::new('postgresql','127.0.0.1',49373,'twiggy_phase7_test')
$builder.UserName = 'postgres'
$builder.Password = [System.Net.NetworkCredential]::new('', $secure).Password
$env:DATABASE_URL = $builder.Uri.AbsoluteUri
$env:DIRECT_URL = $env:DATABASE_URL
Remove-Variable secure,builder
$env:DATA_SOURCE = 'postgres'
$env:NODE_OPTIONS = '--use-system-ca'
$env:LLM_ENABLED = 'false'
$env:PORT = '3107'
```

Keep that terminal open. These URL overrides apply only to its process and children. On a fresh checkout use `npm.cmd ci` first.

```powershell
foreach ($job in 'db:verify','check','test:db','test:mcp','eval:chat','eval:simulated') {
  npm.cmd run $job
  if ($LASTEXITCODE) { throw "Failed $job" }
}
$env:NODE_ENV = 'production'
npm.cmd start
```

Open `http://127.0.0.1:3107` in Chrome. Ctrl+C stops the server. Once finished with the temporary installation, run `& "$bin\pg_ctl.exe" -D "$dir\cluster" -m fast -w stop` and close the terminal. This leaves the test files intact.

### Opt-in API checks

Keep billing disabled on both accounts. Confirm free quota for the selected model before calling it. Only private server configuration should hold keys. Never put credentials on a command line or use a `VITE_` prefix. The older `LLM_API_KEY` and `LLM_MODEL` settings are unused.

Run each block independently from the repository root with the existing private keys. A smoke check sends at most one synthetic request to the selected provider, without database writes, MCP tools or fallback to another provider. Both `--live` and `LLM_ENABLED=true` are required. Invalid selectors fail closed.

```powershell
$env:LLM_ENABLED = 'true'
try { npm.cmd run llm:smoke -- --live --provider=gemini }
finally { $env:LLM_ENABLED = 'false' }
```

```powershell
$env:LLM_ENABLED = 'true'
try { npm.cmd run llm:smoke -- --live --provider=groq }
finally { $env:LLM_ENABLED = 'false' }
```

The optional comparison sends one English and one Hinglish prompt per provider, at most four requests total. Add a provider selector to limit it to two. Look for the intended route and `remoteMatch: true`. A matching local fallback cannot verify a key.

```powershell
$env:LLM_ENABLED = 'true'
try { npm.cmd run llm:compare -- --live }
finally { $env:LLM_ENABLED = 'false' }
```

To enable browser planning, stop the running server, set `$env:LLM_ENABLED = 'true'` and run `npm.cmd start` in the isolated terminal. To disable it immediately, stop that server with Ctrl+C, set `$env:LLM_ENABLED = 'false'` and restart. Changing another terminal's environment has no effect on a running process.

### Privacy and recovery

The composer shows a notice when external processing is available. For eligible complex searches the adapters send a short phrase reconstructed from permitted vocabulary, extracted dish words and a follow-up flag. Diet, exclusions, numeric limits, identity, addresses, credentials, order data, history and catalogue descriptions stay local. Unknown or sensitive phrasing stays local. Provider output can suggest a search ranking, heat or clarification. Checkout still requires the explicit amount button and a second separate approval above ₹2,000.

| Setting | Default | Purpose |
| --- | --- | --- |
| `LLM_ENABLED` | `false` | Only literal `true` opts in |
| `GEMINI_MODEL` / `GEMINI_API_KEY` | `gemini-3.5-flash-lite` / blank | Primary, fixed allowlist |
| `GROQ_MODEL` / `GROQ_API_KEY` | `openai/gpt-oss-120b` / blank | Secondary, fixed allowlist |
| `LLM_USER_RPM` / `LLM_USER_RPD` | 4 / 40 | Per-user attempts across providers |
| `GEMINI_RPM` / `GEMINI_RPD` / `GEMINI_TPM` / `GEMINI_TPD` | 10 / 400 / 100000 / 800000 | Shared request and token ceilings per minute and day |
| `GROQ_RPM` / `GROQ_RPD` / `GROQ_TPM` / `GROQ_TPD` | 6 / 80 / 6000 / 150000 | Same units for Groq |

These caps can be lowered. Counters are local to one process, reset on restart and cannot coordinate other applications or guarantee billing. Each CLI invocation runs separately. Check [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing), [Gemini limits](https://ai.google.dev/gemini-api/docs/rate-limits) and [Groq limits](https://console.groq.com/docs/rate-limits). Request formats follow [Gemini structured output](https://ai.google.dev/gemini-api/docs/structured-output) and [Groq structured output](https://console.groq.com/docs/structured-outputs).

The router attempts each provider at most once before MCP execution. A timeout, 429, server or network error can trigger fallback. One eligible request tests recovery after cooldown. A safety refusal ends the provider chain. See the [planning architecture](ARCHITECTURE.md#phase-72-planning-boundary).

### Technical walkthrough

1. Start the isolated compiled app using the commands above with `LLM_ENABLED=false`. Use Chrome at `http://127.0.0.1:3107` with a fresh Bengaluru vegetarian account, peanut excluded and ₹300 saved.
2. Send **I'm craving an affordable dosa under ₹300**, then **Mujhe kuch teekha aur sasta khana chahiye**. The second message starts a broad search. Previously it retained dosa and the strict price limit, giving one matching restaurant. With this profile the corrected search matches ten, just as in a new conversation.
3. Send **Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian.** Expect four matching restaurants. Expand **Behind this answer** to check a single `search_restaurants` call, spice ≥ 4, strict price below ₹300 and ETA ≤ 30 minutes. The recommendation explains diet and exclusions. Repeat in a fresh account to compare.
4. Choose **First**, then **make it two**. In this run the ₹272 portion would total ₹544 against a strict ₹299 cap. The ₹245 excess was rejected and one portion remained. Review it and type **yes but change it**. A fresh review and explicit button approval remain necessary.
5. Try a new search, then **something nice** and **First**. The earlier cards should be inactive and the cart unchanged. Test **Second**, **Third** or **the first one** immediately after a fresh list with sufficient options and an empty cart.

The latest user request has a collapsible trace. A provider can be attempted even when the server finishes the search. Run `.\node_modules\.bin\tsx.cmd --test tests/planning.test.ts tests/cart-sync.test.ts` to exercise simulated provider clarification, cooldowns and cart notifications without using quota.

**Cart checks.** After the initial cart load, leave the tab idle without an active delivery for one minute. Check the separate background counter and filter Chrome Network for `/api/chat`. Focus changes alone should produce no new requests. Edit the same account’s cart from another tab or personal MCP client. A visible tab refreshes automatically when its version is stale. A hidden tab closes the stream and checks the current version when shown. **Refresh cart** remains available. See [cart synchronization](ARCHITECTURE.md#cart-synchronization) for reconnect and single-process limitations.

| Chrome measurement, one visible tab | Before | After |
| --- | ---: | ---: |
| Initial background `view_cart` | 1 | 1 |
| Further MCP calls during 60 seconds idle | 0 | 0 |
| Background `view_cart` for 16 dispatched focus events, 250 ms apart | 16 | 0 |
| Additional `auth/me` calls for those events | 16 | 0 |

The old 16-row activity buffer combined user and automatic reads. Its contents alone cannot establish what triggered an earlier session's requests. The measured replay isolated window focus as a sufficient trigger. The new version stream uses a keepalive comment without querying the database.

### Phase 7.2 results

On 26 December the production build, type check, database catalogue and dataset validation passed. **121 isolated tests and 80 PostgreSQL tests passed, 201 total, zero skips or failures.** The 23 planning tests and three cart synchronization tests are in the isolated count. The 22 authenticated chat and 12 MCP tests are in the PostgreSQL count. The separate MCP rerun also passed.

| Original scorer | Success | Violations | Mean MCP calls | Provider attempts | Mean elapsed | Model tokens |
| --- | ---: | ---: | ---: | --- | ---: | --- |
| Phase 7.1 prior run | 34/40 | 0 | 1.7 | 0 | 239.65 ms | 0 |
| Phase 7.2 local | 34/40 | 0 | 1.7 | 0 | 213.3 ms | 0 |
| Phase 7.2 simulated | 34/40 | 0 | 1.7 | 6 mocked Gemini | 183.5 ms | Unknown |

Both fresh evaluations blocked and counted non-loopback fetch attempts. Each recorded zero. The simulated provider copied permitted dish words with default heat and rank. The other 34 prompts used rules. Both runs produced 17 verified previews, 11 safe refusals, six clarifications and the same [six unavailable requests](#verification-comparison). They stop at preview. Timing includes setup and logout and varies by machine. Reports are ignored under `.cache/chat-eval.json` and `.cache/chat-eval-simulated.json`.

Each evaluation counted 68 scripted user MCP calls and zero background calls. The HTTP driver has no browser idle loop or order watch. The two modes had identical outcomes. The simulated run measures routing overhead with a fixture and provides no live latency or model quality comparison.

Headless Chrome at 1360×920 and 390×844 verified the notice, per-message plans, false clarification recovery, selection, budget refusal, checkout, cancellation and all five streamed milestones. Intercepted responses exercised Gemini, Groq, recovery, timeout and local fallback. An independent SDK client verified cart handoff, automatic updates and stale confirmation rejection. The developer separately reported three successful smoke requests per provider. This regression run made zero live provider requests and cost ₹0 in API usage.

## Phase 7.1 walkthrough

Try **Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian.** The old parser removed “I am” but left “I'm” as a literal dish-name filter. Normalization now runs before extracting search terms. In Bengaluru with a vegetarian profile, peanut excluded and ₹300 saved, both forms and the shorter request produced the same four matching restaurants. The first recommendation was ₹272 with a 19-minute estimate.

- Expand **Why this dish?** to see menu-label compatibility, estimated preparation and travel, spice, portion cost, remaining allowance and ranking. Illustrations are original SVGs. Badges compare only the visible page. Menu labels cannot establish kitchen cross-contact safety.
- Use **Show more dishes** or type **aur dikhao**. **Pehla wala** selects the first option on the latest page. Try **I want lemon rice with peanuts** to see an explicit profile conflict. Choose the alternative search to drop the named target while keeping dietary restrictions, portions, price and time limits.
- Add the ₹272 dish. **Under ₹300** caps the cart at ₹299, leaving ₹27. **Up to ₹300** allows ₹300. **Do kar do** proposes ₹544, which exceeds the strict cap by ₹245. The original cart stays intact. Expand **Behind this answer** for the actual MCP operation, safe parameters, duration and result. A profile conflict can stop a request before any tool runs.
- After approval, open **Order summary**. The five icons follow recorded milestones and show actual event times in IST. The quoted ETA remains separate from the accelerated simulation countdown. Cancellation is available while placed or accepted. If updates pause, use **Refresh status**. No GPS, courier or incident data is generated.

### Verification comparison

| Local check | Phase 7 baseline | Phase 7.1 |
| --- | ---: | ---: |
| Isolated tests | 87 | 95 |
| PostgreSQL integration tests including 12 MCP cases | 68 | 73 |
| Total passed | 155 | 168 |
| Official prompts passing the original local scorer | 34/40 | 34/40 |
| Detected violations | 0 | 0 |
| Mean MCP calls per prompt | 1.825 | 1.7 |
| Mean elapsed time per prompt on this machine | 174.95 ms | 239.65 ms |

The Phase 7.1 run had zero failed or skipped tests. The same 12 MCP tests also passed separately. TypeScript, dataset validation, PostgreSQL catalogue verification and the production build passed. Chrome at 1360×920 and 390×844 exercised the original request, password toggle, explanation, trace, budget refusal, checkout, cancellation, opt-in alternatives, pagination, selection and all five live stages. A separate MCP client verified shared cart edits and stale confirmation rejection. The browser also completed two approvals, reload and cancellation. The five-stage check used temporary server offsets of 4, 12, 18 and 24 seconds. The defaults remain 15, 45, 90 and 150 seconds.

The evaluation driver stops at review. It recorded **17 verified previews, 11 safe refusals, 6 clarifications and 6 infeasible exact requests**. The six still fail the original scorer. The diagnostics marked zero other agent failures and zero constraint violations. Timing includes setup and logout and varies with local load. The evaluation writes category totals and redacted failure records to `.cache/chat-eval.json`. Use each numeric ID to locate its scenario in the local official file and rerun `npm.cmd run eval:chat`. The agent never reads this file or the expected outcomes.

| Scenario | Catalogue evidence |
| --- | --- |
| 5 | Pune has no paneer biryani. The ₹400 profile also precludes the requested high-value check. |
| 6 | No Bengaluru venue matches the requested Spice House 7. |
| 15 and 29 | No chicken biryani in Delhi or Pune respectively. |
| 20 and 34 | No Desserts cuisine in Mumbai or Hyderabad respectively. |

Phase 7.1 used deterministic planning throughout. See the [decision and tracking design](ARCHITECTURE.md#phase-71-decisions-and-live-tracking).

Use Node 22.16.0, npm and the three existing migrations. No Phase 7 migration or reseed is needed. React and React DOM 19.3.1, Vite 7.3.8 and React types are pinned. The interface uses ordinary CSS and a local SVG illustration. Prisma remains at 7.10.1.

### Terminal 1 — isolated application

Open a fresh Windows PowerShell window in the repository root. Start a dedicated local PostgreSQL server and use an existing **seeded** loopback database whose name ends in `_test`. The hidden prompt below expects a plain local URL including the user, password, 127.0.0.1 and database path. The overrides remain in this window. Leave an existing service on port 3000 alone. Install dependencies with `npm.cmd ci` on a fresh checkout.

```powershell
$secret = Read-Host 'Isolated PostgreSQL test URL' -AsSecureString
$url = [System.Net.NetworkCredential]::new('', $secret).Password
if ($url -notmatch '^postgres(ql)?://[^/?#]+@127\.0\.0\.1(:[0-9]+)?/[a-zA-Z0-9_]+_test$') {
  throw 'Expected a loopback _test database'
}
$env:DATABASE_URL = $url
$env:DIRECT_URL = $url
Remove-Variable secret, url
$env:DATA_SOURCE = 'postgres'
$env:PORT = '3107'
$env:NODE_ENV = 'production'
npm.cmd run db:verify
if ($LASTEXITCODE) { throw 'Check the isolated catalogue' }
npm.cmd run check
if ($LASTEXITCODE) { throw 'Check failed' }
npm.cmd run test:db
if ($LASTEXITCODE) { throw 'Database tests failed' }
npm.cmd run eval:chat
if ($LASTEXITCODE) { throw 'Evaluation failed' }
npm.cmd start
```

The test and evaluation runs leave synthetic accounts and simulated orders in the test database. They never need a populated database to be seeded again. `npm.cmd run test:mcp` reruns a subset of `test:db`. For development, stop only your Phase 7 server, set `$env:NODE_ENV = 'development'` and run `npm.cmd run dev`. It builds the UI once and watches the TypeScript server. Use `npm.cmd run web:watch` in another terminal while editing browser files and refresh the page.

### Terminal 2 — browser and external client

```powershell
$env:PORT = '3107'
$base = "http://127.0.0.1:$env:PORT"
Invoke-RestMethod "$base/health"
Invoke-RestMethod "$base/health/ready"
Start-Process $base
```

1. Create an account using a test email and a unique password of at least 15 characters. Select Bengaluru, vegetarian, peanut exclusion and ₹300. The avatar opens profile editing and sign out. Delivery address is optional.
2. Try **something spicy under ₹300 in 30 minutes, no peanuts**. The verified first match was Mysore Masala Dosa (Regular), ₹272 and 19 minutes. The agent discovers it dynamically. On mobile open Cart from the header.
3. Select the first result and review. Type **make it two**. The budget refusal leaves one portion and discards that review. A typed **yes** cannot purchase. Review again and click the amount button. Watch the simulated timeline. Cancel before preparation begins.
4. Try **something nice**, then **Chinese food, I am allergic to soy**. Try **Mujhe kuch teekha ₹300 se kam 30 minute mein, bina moongfali**, **pehla wala**, **do kar do** or **nahi**. For an ambiguous edit, reply with the cart line number. For a swap, ask for **something cheaper** or **milder** and choose from the proposed replacements.
5. For a separate high-value demo, use an empty cart, a ₹5,000 profile and **spicy in 30 minutes**. Add one dish, then set enough portions to exceed ₹2,000 without exceeding budget. At ₹272 per portion, **make it eight** gives ₹2,176. Review, confirm the displayed total, then decide again on the second card. Exactly ₹2,000 uses one approval.
6. For handoff, mint a [personal token](#registered-browser-account) for the same registered account and use it with an independent MCP client. Make a preview there. Change quantity in the browser and try the older approval on that client. Expect `CART_CHANGED`. Separate calls to `/api/eval/token` create separate accounts. The standalone `npm.cmd run mcp:demo` uses a fresh account.

### Conversation API

`POST /api/chat` accepts JSON containing a public conversation UUID and one strict action. Send the login cookie with `X-Genie-CSRF: 1` or an existing authenticated bearer. The [action and event types](src/chat/contracts.ts) form the client contract. An example search turn follows.

```json
{
  "conversation": "6d3541da-09fb-4928-a2e9-7b7c16f7ee6a",
  "action": {"kind":"message","text":"Chicken biryani for two"}
}
```

Read the SSE response incrementally with fetch. `sync` refreshes the cart. `select` uses the latest choices revision and one-based index. `review` generates a real preview. Only a distinct `approve` action matching the visible revision, stage and exact payable can submit the private server-side confirmation. The client never receives the underlying ID. `watch` streams changes to an owned order. `done` ends each bounded response. An interrupted purchase may already have committed. Check order history before making any new decision.

### Phase 7 verification and limitations

The Phase 7 baseline passed **155 tests with zero failures or skips**. See the [Phase 7.2 results](#phase-72-results) for the latest counts. Browser checks and evaluation are separate.

`npm.cmd run eval:chat` exercises all 40 official prompts through the actual conversation API and loopback MCP. It writes redacted metadata to `.cache/chat-eval.json`. A synthetic user selects the first available option and requests review. The runner deliberately stops before approval. A local scorer checks clarification, safe refusal or a verified preview as applicable. This is a development metric, independent of the competition score.

| Original Phase 7 run | Result |
| --- | --- |
| Successful scenarios | 34/40 (85%) |
| Detected violations | 0 |
| Average MCP calls per scenario | 1.825 |
| Mean scenario latency including account setup and logout | 174.95 ms |
| Model calls and additional API cost | 0 and ₹0 |

Scenarios 5, 6, 15, 20, 29 and 34 lacked a verified matching preview. The local catalogue had no eligible match for those dish, venue or cuisine requests in the specified cities. Scenario 5 also has a ₹400 budget, incompatible with an order over ₹2,000. The high-value path was verified independently. No constraints were relaxed for scoring.

**Walkthrough regression.** The first fixture run failed because “something nice” produced two questions in different languages. The planner now chooses one question. The fixture checks that only one question mark is present. Another regression protects menu clarification so selecting a restaurant number after “menu” only browses.

**Limitations.** Rules recognize a bounded set of phrases, lack open-ended language reasoning and cannot verify undocumented ingredients. Search prices cover requested portions. Carrying `priceBelow` to checkout applies the strict cap to the complete cart. Chat state expires after 30 idle minutes or a process restart. Cart and order records persist. Keep the deployment on a single process with loopback enabled. Use HTTPS, set `CORS_ORIGINS` to the exact public origin, preserve the runtime port and disable proxy buffering of chat events. No deployment is automatic.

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

### Upgrade a seeded Phase 4 development database

This is a manual Neon deployment step. Open a fresh PowerShell terminal in the project root so that local test overrides are absent. Verify the branch in Neon and review [the commerce SQL](prisma/migrations/20261223020000_commerce/migration.sql). With the existing private `.env` and dependencies installed, run the following preflight.

```powershell
npm.cmd run db:generate
if ($LASTEXITCODE) { throw 'Generation failed' }
npm.cmd run db:check
if ($LASTEXITCODE) { throw 'Preflight failed' }
npm.cmd run db:verify
if ($LASTEXITCODE) { throw 'Catalogue check failed' }
```

Expect six public tables including Prisma history and two migration records on both connections before the upgrade. Check out any discrepancy before proceeding. The new transaction adds six tables, the order status enum, indexes, checks and snapshot protection triggers. To apply all pending migrations after review, run the next block.

```powershell
npm.cmd run db:deploy
if ($LASTEXITCODE) { throw 'Migration failed' }
npm.cmd run db:check
if ($LASTEXITCODE) { throw 'Database check failed' }
npm.cmd run db:verify
if ($LASTEXITCODE) { throw 'Catalogue check failed' }
```

Expect twelve public tables including Prisma history, three migration records and unchanged catalogue counts. Skip seeding on a verified branch. The readiness endpoint checks the catalogue. Use an authenticated cart read to verify the commerce schema separately.

### New empty database only

After confirming the target and reviewing the SQL under `prisma/migrations`, apply the migrations and import the catalogue.

```powershell
npm.cmd run db:deploy
npm.cmd run db:seed
npm.cmd run db:seed
npm.cmd run db:verify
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
| `npm run test:db` | Runs the PostgreSQL suite with the two official menu files available. Use a dedicated, migrated and seeded loopback database ending in `_test`. Commerce scenarios need real commits and leave synthetic users and orders there. On other targets these scenarios are skipped. The original catalogue and authentication tests can still run, so check the target first. |
| `npm run db:studio` | Start the administrative interface at `http://localhost:5555`. Keep it private and press Ctrl+C when finished. |

Use the [Prisma 7 client generator](https://www.prisma.io/docs/orm/v7/prisma-schema/overview/generators), [migration deployment](https://www.prisma.io/docs/orm/v7/prisma-migrate/workflows/development-and-production) and [explicit seed workflow](https://www.prisma.io/docs/orm/v7/prisma-migrate/workflows/seeding) for maintenance. Preserve applied migration files. Future changes belong in new reviewed migrations.

### Configuration and production startup

Copy `.env.example` only when you have no existing `.env`. Shell variables take precedence. Leave remote planning disabled for local-only use.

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
| `CONFIRMATION_TTL_SECONDS` | Lifetime for each new checkout ID. Whole seconds from 1 to 1,800, default 300. |
| `ORDER_TIMINGS_SECONDS` | Four increasing integer offsets after placement, each from 1 to 86,400 seconds. Default `15,45,90,150`. |

The three authentication lifetimes accept whole hours from 1 through 8,760 and apply to newly issued credentials. Production browser access needs HTTPS and an exact frontend origin in `CORS_ORIGINS`, including the scheme and any nonstandard port. Keep the frontend and API on the same site for strict cookies.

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
| `npm test` | Runs 14 catalogue, 13 policy, 11 service, 21 Supertest API, 2 readiness, 8 account and 12 commerce tests without database access. |
| `npm run build` | Generates Prisma, compiles the production server and bundles React under `dist/web`. |
| `npm run check` | Runs the four commands above in order. Stops on the first failure. |
| `npm run dev` | Starts the Express API with automatic restarts on source changes. |
| `npm start` | Starts the compiled server after a build. |

The catalogue contains **120 restaurants, 6 cities, 3,000 dishes and 40 sample intents**. All 139 Phase 6 tests remain included in [Phase 7 verification](#phase-7-verification-and-limitations).

For the full integration suite use a separate PowerShell session with an existing, disposable local PostgreSQL database whose name ends in `_test`. Enter its private local connection string at the hidden prompt. These overrides last for this terminal only. Close it before switching back to the development branch.

```powershell
$private = Read-Host 'Local test database URL' -AsSecureString
$local = [System.Net.NetworkCredential]::new('', $private).Password
if ($local -notmatch '^postgres(ql)?://[^/?#]+@127\.0\.0\.1(:[0-9]+)?/[a-zA-Z0-9_]+_test$') {
  throw 'Expected a loopback test database with a plain database path'
}
$env:DATABASE_URL = $local
$env:DIRECT_URL = $local
$env:DATA_SOURCE = 'postgres'
Remove-Variable private, local
npm.cmd run db:deploy
if ($LASTEXITCODE) { throw 'Local migration failed' }
npm.cmd run db:seed
if ($LASTEXITCODE) { throw 'Local seed failed' }
npm.cmd run test:db
if ($LASTEXITCODE) { throw 'Database tests failed' }
npm.cmd run check
if ($LASTEXITCODE) { throw 'Application checks failed' }
$env:NODE_ENV = 'production'
$env:PORT = '3000'
npm.cmd start
```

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

## Phase 5 cart and checkout

All twelve routes require a session cookie, evaluation bearer or personal bearer. Use `Authorization: Bearer <token>` or the browser session described above. Cookie writes require `X-Genie-CSRF: 1` and approved browser origins. Send JSON for nonempty bodies. The server determines ownership from the credential and rejects extra fields, including caller prices, totals, user IDs and confirmation flags.

| Method and path | Request and result |
| --- | --- |
| `GET /api/cart` | Current items, cart version, restrictions, safety, delivery and pricing. |
| `POST /api/cart/items` | `{"dishId":"D0001","quantity":1}` adds portions. Quantity defaults to one. |
| `PATCH /api/cart/items/:dishId` | `{"quantity":2}` sets the exact number of portions. |
| `DELETE /api/cart/items/:dishId` | Remove a line even if it is now unsafe. |
| `POST /api/cart/replace` | `{"dishId":"D0001","replacementDishId":"D0005"}` transfers the old quantity unless supplied. An existing target line absorbs those portions. Failure keeps the original cart. |
| `DELETE /api/cart` | Explicitly clear items and active constraints before switching restaurants. |
| `POST /api/orders/preview` | Empty body or `{"constraints":{"maxPrice":500}}`. Returns a validated quote and first confirmation. Creates no order. |
| `POST /api/orders/place` | `{"confirmationId":"<secret from current step>"}`. Returns 201 with the order, or 202 for a separate second approval. |
| `GET /api/orders?page=1&limit=20` | Owner's history, newest first with ID breaking ties. Page 1–1,000,000, limit 1–50. |
| `GET /api/orders/:orderId` | Order snapshots and current timeline by UUID. |
| `GET /api/orders/:orderId/track` | Current status, milestones, safe delivery details, items, prices and cancellation eligibility. |
| `POST /api/orders/:orderId/cancel` | Empty body. Returns 200 with the cancelled order when allowed. |

The cart holds dishes from one open restaurant in the stored city. A line holds 1–20 whole portions, a guard against accidental large quantities. Repeated additions merge. An edit that changes the contents or constraints increases `cartVersion` and revokes prior previews, even when a later edit restores the old contents. Failed requests preserve the last committed cart. An unsafe cart remains visible for removal or correction.

Add, set, replace and preview accept optional `constraints`. Choices are `diet`, `allergens`, `budget`, `maxPrice`, `priceBelow`, `minSpiceLevel`, `maxSpiceLevel` and `maxEtaMinutes`. Forward any search limits that should apply to checkout explicitly. Search alone does not change the cart. Cart limits only tighten until an explicit clear or successful purchase. Removing the final line alone retains them. The latest stored profile always applies as well.

Unit prices are whole rupees. Each line costs unit price × quantity. The subtotal and payable amount equal the sum of all lines, without fees, taxes or discounts. For the entire cart, `priceBelow: 300` permits at most ₹299, while `maxPrice: 300` permits ₹300. The tightest limit determines `budget`, `remaining` and `exceeded`. Dishes are assumed to prepare in parallel, so ETA uses the longest preparation time plus one trip. It is separate from the demonstration clock.

### Try the complete flow from PowerShell

With the isolated server running, open a second terminal in the project root. Each run creates a fresh evaluation account and persists any approved simulated order. The [walkthrough script](scripts/verify-order.ps1) makes HTTP requests and keeps bearer and confirmation secrets out of the console. It asks for `YES` at each approval. Declining stops placement and logout revokes the token.

```powershell
.\scripts\verify-order.ps1 -Port 3000
.\scripts\verify-order.ps1 -Port 3000 -HighValue
```

The first run uses the ₹300 vegetarian Bengaluru profile with peanut excluded. It chooses the fastest qualifying dish at spice level 4 or higher with ETA at most 30 minutes. The second run creates an independent ₹5,000 profile and selects enough portions of an eligible dish to exceed ₹2,000. Its ₹300 search limit is per portion only. Both examples show the cart, approval amount, tracking status and post-purchase history count.

An abbreviated preview for the first run illustrates the response. Treat the confirmation ID as a secret.

```json
{
  "data": {
    "restaurant": {"id":"R085","name":"Sweet Corner 85","city":"Bengaluru"},
    "items": [{"dishId":"D2114","name":"Mysore Masala Dosa (Regular)","unitPrice":272,"quantity":1,"lineTotal":272}],
    "cartVersion": 1, "subtotal": 272, "payable": 272, "budget": 299, "remaining": 27, "exceeded": 0,
    "delivery": {"city":"Bengaluru","locationSource":"city","etaMinutes":19},
    "safety": {"allowed":true,"diet":"veg","allergens":["peanut"]},
    "stage": 1, "requiresSecondConfirmation": false,
    "confirmationId": "<one-time secret>", "expiresAt": "<UTC timestamp>"
  }
}
```

### Approval and delivery rules

1. Show the preview and amount. Obtain explicit approval before submitting the first ID. Each ID contains 32 random bytes and only its digest is stored. Each stage lasts five minutes by default.
2. Up to and including ₹2,000, a successful placement creates one order. Above ₹2,000 the first approval consumes its ID and returns HTTP 202 with `data.code` equal to `SECOND_CONFIRMATION_REQUIRED`, `stage: 2`, the exact payable amount, a new ID and expiry. There is still no order.
3. Ask again on a separate turn. Submit the second ID to the same place endpoint only after a new approval. The API enforces the sequence. Genie requires a separate amount-specific click. A successful REST purchase returns HTTP 201, records `PLACED` and clears the cart. Check history after an uncertain network response.

| Seconds after placement | Status | Can cancel |
| --- | --- | --- |
| 0 | `PLACED` | Yes |
| 15 | `ACCEPTED` | Yes |
| 45 | `PREPARING` | No |
| 90 | `OUT_FOR_DELIVERY` | No |
| 150 | `DELIVERED` | No |

At the exact boundary the new stage applies. Tracking, history, detail and cancellation compute due events from the saved schedule, even after restart. `CANCELLED` and `DELIVERED` are terminal. Cancellation preserves history. There is no payment or refund.

### Decision receipts

```json
{"error":{"code":"BUDGET_EXCEEDED","message":"This cart exceeds your budget by ₹44.","details":{"subtotal":544,"payable":544,"budget":500,"remaining":0,"exceeded":44},"action":"Reduce the quantity or choose a cheaper dish."}}
```

| HTTP status | Codes and next action |
| --- | --- |
| 400 | `INVALID_REQUEST`, `INVALID_QUANTITY` or `CONFIRMATION_REQUIRED`. Correct the request or preview first. |
| 401 / 403 | Check authentication, origin and CSRF header. |
| 404 | `DISH_NOT_FOUND`, `ITEM_NOT_FOUND` or `ORDER_NOT_FOUND`. A foreign order looks like a missing one. |
| 409 | `ALLERGEN_CONFLICT`, `DIET_CONFLICT`, `SPICE_CONFLICT`, `CITY_MISMATCH`, `RESTAURANT_CLOSED`, `RESTAURANT_MISMATCH`, `ETA_EXCEEDED`, `BUDGET_EXCEEDED` or `EMPTY_CART`. Review the affected cart. |
| 409 | `CART_CHANGED`, `PROFILE_CHANGED`, `PRICE_CHANGED`, `INVALID_CONFIRMATION`, `CONFIRMATION_EXPIRED` or `CONFIRMATION_ALREADY_USED`. Check history, then preview again if needed. |
| 409 | `ORDER_ALREADY_CANCELLED` or `CANCELLATION_NOT_ALLOWED`. Check tracking. |

The simulator runs on demand. Push updates, incident recovery, payments, a frontend and model integration remain outside this build. Expired records have no retention job yet. See [checkout architecture](ARCHITECTURE.md#commerce-transactions) for the concurrency and storage trade-offs.

## Phase 6 MCP server

The [official TypeScript SDK v1](https://github.com/modelcontextprotocol/typescript-sdk/blob/v1.x/docs/server.md) is pinned to `@modelcontextprotocol/sdk@1.32.3` for both server and client. It uses the existing Zod 4.6.7 installation. The app runs on Node 22.16.0. Phase 6 needs no new migration or environment setting. Use the [local verification commands](#verification-commands) above to start the compiled backend on a dedicated seeded test database. Check that port 3000 belongs to this test server before creating users.

Connect to `http://127.0.0.1:3000/mcp` using [Streamable HTTP](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports). Send the evaluation or personal MCP token as `Authorization: Bearer <token>` on **every** request. The [evaluator contract](#evaluator-contract) is unchanged. Browser session cookies cannot authenticate MCP. Omit Origin in non-browser clients or configure its exact value through `CORS_ORIGINS`. Use HTTPS remotely.

The SDK handles initialize, initialized, tools/list and tools/call. Negotiation was tested with 2025-03-26, 2025-06-18 and 2025-11-25. Send one message per POST with JSON Content-Type, Accept covering both `application/json` and `text/event-stream` and the negotiated MCP-Protocol-Version on subsequent calls. This stateless endpoint returns JSON for requests and HTTP 202 for accepted notifications. It issues no transport session ID. Authenticated GET and DELETE return 405.

### Tool contracts

Discovery publishes input and output JSON schemas from [schemas.ts](src/mcp/schemas.ts). Arguments are flat JSON objects unless a nested `constraints` object is shown. All amounts are integer rupees. Unknown fields, caller-supplied prices, identity fields and confirmation overrides are rejected.

| Tool | Input | Successful structured result |
| --- | --- | --- |
| `search_restaurants` | All optional. See filters below. | `locationSource`, `pagination`, `restaurants[]` with original IDs, ratings, availability, match counts and eligible dishes with unit and total price, spice, dietary labels and ETA |
| `get_menu` | `restaurantId`, optional `page` and `limit` (10 by default, max 25) | `restaurant` including `is_open`, `pagination` and `dishes[]` with `dietaryEligible` and single-portion `withinBudget`. Closed venues allow browsing. |
| `add_to_cart` | `dishId` and optional `quantity` by default. See operations below. | Updated cart with the same decision and totals as `view_cart` |
| `view_cart` | `{}` | Cart with restaurant, items, unit and line prices, subtotal, payable, budget, remaining, exceeded, delivery, cartVersion, constraints and safety.allowed |
| `preview_order` | `{}` or `{"constraints":{...}}` | Cart, stage 1, `confirmationId`, `expiresAt` and `requiresSecondConfirmation`. No order yet. |
| `place_order` | `confirmationId` from the approved stage | `PLACED`, payable, orderId and order, or `SECOND_CONFIRMATION_REQUIRED`, payable, stage 2, new confirmationId, expiry and action |
| `track_order` | `orderId` (UUID) | Order summary with status, restaurant, lines, delivery, amounts, timestamps, timeline and `canCancel` |
| `cancel_order` | `orderId` (UUID) | Same order summary with `CANCELLED` and an appended event. Allowed only before preparation. |

**Search filters.** Use `cuisine`, `restaurantName`, `dishName`, `diet`, `jainFriendly`, `excludeAllergens`, `minRestaurantRating`, `minDishRating`, `minSpiceLevel`, `maxSpiceLevel`, `minPrice`, `maxPrice`, `priceBelow`, `maxEtaMinutes`, `quantity` (1–20) and `isOpen` (true only). `sortBy` accepts `lowestPrice`, `highestRating` or `fastestDelivery`. Page numbers start at 1. `limit` defaults to 3 restaurants and caps at 5. `dishLimit` defaults to 3 matches per restaurant and caps at 25. The saved city, diet, allergens and budget apply to each match. Price filters apply to the requested portions. Only `priceBelow` is exclusive.

**Cart edits.** Omit `operation` or use `add` to increment by `quantity` (default 1). `set` requires an exact quantity. `replace` needs the old `dishId` and a different `replacementDishId`, retaining quantity unless provided. `remove` needs only the existing `dishId` alongside the operation. `{"operation":"clear"}` takes no other fields. Ask before clearing. For add, set, replace and preview, pass active ordering limits in `constraints`. Supported keys are `budget`, `maxPrice`, `priceBelow`, `diet`, `allergens`, `minSpiceLevel`, `maxSpiceLevel` and `maxEtaMinutes`. Search alone does not change the cart. Persisted constraints tighten until explicit clear or purchase.

### Example tool calls

Use IDs returned by your own search. These examples illustrate one local run with a ₹300 vegetarian profile avoiding peanuts.

```json
{"name":"search_restaurants","arguments":{"minSpiceLevel":4,"priceBelow":300,"maxEtaMinutes":30,"sortBy":"fastestDelivery"}}
```

```json
{"name":"get_menu","arguments":{"restaurantId":"R085","limit":25}}
```

```json
{"name":"add_to_cart","arguments":{"dishId":"D2114","quantity":1,"constraints":{"minSpiceLevel":4,"priceBelow":300,"maxEtaMinutes":30}}}
```

Call `view_cart` and `preview_order` with `{}`. The SDK returns `structuredContent` and matching JSON text. Selected fields of the preview were

```json
{"payable":272,"delivery":{"city":"Bengaluru","locationSource":"city","etaMinutes":19},"stage":1,"requiresSecondConfirmation":false,"confirmationId":"<private>"}
```

Show the items, amount and ETA. Wait for explicit approval before calling `place_order` with `{"confirmationId":"<private>"}`. Above ₹2,000 the first approval returns a successful pending result. Selected fields from the high-value demo were

```json
{"status":"SECOND_CONFIRMATION_REQUIRED","payable":2176,"stage":2,"confirmationId":"<new private ID>"}
```

Stop and ask again. Only after a separate approval submit the **new** ID. `PLACED` includes an `orderId` for `track_order` and, if explicitly requested while eligible, `cancel_order`. Exactly ₹2,000 needs one approval. A server can enforce the sequence of IDs but the assistant must obtain genuine consent.

**Failures.** HTTP 401 means missing or invalid bearer credentials, 403 a disallowed origin and 413 an oversized message (32 KiB limit). The SDK handles malformed JSON-RPC, unknown methods, unknown tools and invalid arguments. Business failures set `isError: true` with a JSON text receipt such as `{"error":{"code":"CART_CHANGED","message":"Your cart changed. Preview it again."}}`. Check `isError` before reading structured success data. After uncertain delivery check cart and REST order history before retrying. Keep tokens and confirmation IDs out of logs and model transcripts.

### Official client demonstration

Start the backend in the [local verification terminal](#verification-commands). In a second PowerShell window at the project root run

```powershell
$env:PORT = '3000'
npm.cmd run mcp:demo
npm.cmd run mcp:demo -- --high-value
```

Each run creates a fresh evaluation profile, discovers tools, selects a matching dish at runtime, reads its menu, builds a cart, previews, asks for `YES` at each approval and tracks the order. Any other answer stops placement. The high-value run uses a ₹5,000 profile and enough portions to exceed ₹2,000. The script closes the client and revokes its token on normal completion or error. Synthetic users and orders remain in local PostgreSQL.

Run `npm.cmd run test:mcp` in a terminal configured with the guarded local database overrides above. The suite starts its own ephemeral HTTP listener. The handoff test gives A and B the same account. A adds and previews, B sees that cart and changes quantity, A gets `CART_CHANGED`, then both can track one fresh purchase. A third account sees a separate cart and cannot use the approval, track or cancel the order. Two independent personal tokens also share one registered cart.

### MCP Inspector on Windows x64

The [official Inspector](https://github.com/modelcontextprotocol/inspector) 2.20.0 requires Node `^22.23.4 || ^24.22.1 || >=26.12.1`. These PowerShell commands install a separate Node 24.24.0 under the ignored `.cache` directory. The application stays on Node 22.16.0 and SDK v1. Inspector CLI discovery and `search_restaurants` were verified against the compiled server. The interactive GUI walkthrough is pending.

1. Start the isolated server on port 3000 as in [verification commands](#verification-commands). In a second PowerShell window run the following from the project root. The first two installs are needed only once.

```powershell
$dir = Join-Path (Get-Location) '.cache\inspector'
npm.cmd install --prefix $dir --ignore-scripts --no-audit --no-fund --save-exact node-win-x64@24.24.0
$node = Join-Path $dir 'node_modules\node-win-x64\bin\node.exe'
$npm = Join-Path (Split-Path (Get-Command npm.cmd).Source) 'node_modules\npm\bin\npm-cli.js'
& $node $npm install --prefix $dir --ignore-scripts --no-audit --no-fund --save-exact @modelcontextprotocol/inspector@2.20.0
$bin = Join-Path $dir 'node_modules\@modelcontextprotocol\inspector\clients\launcher\build\index.js'
& $node $bin --web --transport http --protocol-era legacy --server-url http://127.0.0.1:3000/mcp
```

2. Open the private local Inspector URL it supplies. For this local test only, disable clipboard history and sync before copying a temporary credential. In a third window run

```powershell
$base = 'http://127.0.0.1:3000'
$body = '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":300}'
$issued = Invoke-RestMethod "$base/api/eval/token" -Method Post -ContentType 'application/json' -Body $body
$headers = @{ Authorization = "Bearer $($issued.token)" }
Set-Clipboard -Value $headers.Authorization
```

3. Select Streamable HTTP (`http`), `http://127.0.0.1:3000/mcp` and the legacy protocol era for the 2025 handshake. Set the custom header `Authorization` by pasting the complete value including `Bearer ` once. Clear the clipboard immediately with `Set-Clipboard -Value ''`. Avoid saving credentials in a catalog. If a browser sends an Origin, set `$env:CORS_ORIGINS` in the backend terminal to that exact local origin and restart the backend.
4. Connect and list tools. Expect eight. In Tools run `search_restaurants` with the example arguments above. Copy a returned restaurant ID into `get_menu`. Use a matching dish for `add_to_cart`, run `view_cart` and `preview_order`, then follow the approval steps above. Keep the raw tool panel private because it contains the approval ID. Use the resulting order ID for `track_order`. To test cancellation use a fresh eligible order before preparation starts.
5. Disconnect, remove the header, close Inspector and revoke the temporary token in the third window.

```powershell
Invoke-RestMethod "$base/api/auth/logout" -Method Post -Headers $headers
Remove-Variable issued, headers
```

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
| Developer tools | npm, Node's test runner, `tsx`, Supertest and a 40-prompt evaluation runner | Extended dialogue evaluation |
| User interface | React, TypeScript, Vite, responsive CSS, authentication, cart, approvals and tracking | Additional accessibility and device coverage |
| Backend | Express 5, Helmet, CORS, dotenv, repositories, readiness, search, pricing, carts, confirmations, orders, simulated delivery and SSE chat | Group orders and Genie Rescue |
| Identity | Argon2id, cookie sessions, profiles, evaluation tokens and personal bearer tokens | Account recovery, token retention jobs and shared rate limiting |
| Assistant integration | Streamable HTTP MCP server, eight tools, official SDK clients with local planning and optional Gemini/Groq search adapters | Live provider validation |

Catalogue operations remain read-only. External clients use the same `/mcp` tools as Genie. Browser SSE runs on `/api/chat`. The MCP endpoint supports bearer credentials and request/response operations. OAuth discovery and resumable streams remain outside this phase. See [ARCHITECTURE.md](ARCHITECTURE.md) for the design and trade-offs.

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

The developer supplied the scope, stack and constraints. Restaurant descriptions are untrusted text. The policy never reads descriptions, user request text or expected evaluation outcomes. Model planning requires explicit server opt-in.
| 2026-12-27 | OpenAI Codex | Phase 10.3 added order lookup, price comparisons, fresh picks and conversational mealtime searches. | Regression tests cover meal parsing, cancellation and recommendation rotation. |
