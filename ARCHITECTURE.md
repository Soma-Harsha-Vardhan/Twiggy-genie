# Twiggy Genie architecture

## Implemented scope

Phase 2B implements an Express 5 Commerce API and local CLI tools. The five HTTP routes cover health, restaurant discovery, menu browsing and structured dish search. PostgreSQL, Prisma, authentication, checkout, the MCP server, the agent and the frontend remain planned.

## System design

The current and planned components are labelled separately. Dotted lines show future connections. Both Genie and external assistants will reach commerce operations through one MCP tool server.

```mermaid
flowchart TB
  subgraph current["Implemented"]
    files["Restaurants and dishes"] --> loader["Validated menu"]
    loader --> cli["Validation CLI"]
    samples["Sample intents"] --> validation["Validate and discard expected outcomes"]
    validation --> cli
    loader --> repo["In-memory JSON repository"]
    api["Express Commerce API"] --> routes["Routes and controllers"]
    routes --> repo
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
    prisma["Prisma repository"] --> db[("PostgreSQL")]
  end

  mcp -.->|HTTP| api
  routes -.->|Future repository implementation| prisma
```

## HTTP lifecycle and module boundaries

1. `src/config.ts` loads optional dotenv values without replacing shell overrides. Both the source and compiled code resolve the menu relative to the project root. `src/server.ts` validates configuration, builds the repository and starts listening only after menu validation succeeds. SIGINT and SIGTERM drain connections for up to ten seconds.
2. `src/repository.ts` implements `MenuRepository` with a validated snapshot and a restaurant ID index. The asynchronous interface supplies restaurant rows, a single record, a menu by restaurant and the full search input. No request reads a file. A Prisma adapter can provide the same methods without changing policy or search calculations.
3. `src/app.ts` creates the app without opening a port. It sets Helmet headers, JSON escaping, an origin allowlist for browsers, safe request logging and a 32 KiB JSON limit. Tests pass the app directly to Supertest.
4. `src/http/routes.ts` binds the public paths to `src/http/controllers.ts`. Controllers validate inputs with Zod, invoke the repository and services, then paginate the ordered results. `src/services/restaurants.ts` shares restaurant filtering and selects public restaurant fields explicitly.
5. `src/http/middleware.ts` returns JSON errors for invalid requests, missing resources and unexpected failures. Request logs contain only the method, route template, HTTP status and elapsed time. Neither logs nor error responses include stack traces, raw bodies or credentials.

| API path | Current responsibility |
| --- | --- |
| `GET /health` | Report successful startup. |
| `GET /api/restaurants` | Browse available or closed restaurants using location, availability, name, cuisine and rating. |
| `GET /api/restaurants/:restaurantId` | Resolve an official ID and return public fields. |
| `GET /api/restaurants/:restaurantId/menu` | Browse a restaurant's dishes with sorting and pagination. |
| `POST /api/search` | Find groups of eligible dishes for a structured profile. |

See the [API examples](README.md#commerce-api) for field names, status codes and responses.

### Current search data flow

1. `loadMenu()` reads restaurants and dishes. Zod checks field types, counts, ranges and labels. The loader then checks city coverage, ID uniqueness and references. Only the separate `loadCatalogue()` path reads `intents.json` for validation.
2. `searchMenu(menu, profile, filters)` validates the request. It adds request-specific exclusions to the profile restrictions. Invalid inputs fail before searching.
3. `resolveDestination()` prefers the supplied latitude and longitude. For a city-only profile it averages all restaurant latitudes and longitudes in that city before filtering. This estimate stays fixed across dietary, budget and availability changes for the same v1 data.
4. The service indexes open restaurants in the profile city by ID after checking restaurant name, cuisine and rating. For each dish it finds the parent and calls `checkDish()`. A declared allergen wins over a diet mismatch. The same dish must meet the name, rating, Jain flag and spice constraints.
5. `calculatePrice()` multiplies whole rupees by quantity. `fitsBudget()` enforces the profile budget and price filters together. `estimateEtaMinutes()` adds preparation time to travel minutes rounded up at an assumed 20 km/h using Haversine distance. The result must be at most `maxEtaMinutes` when provided.
6. Only a passing dish creates or extends a restaurant group. A second map keeps one group per restaurant. The two maps allow a single scan of the dishes. The output includes matched dishes, totals, ETAs and the location source. Restaurant descriptions are omitted.
7. On explicit sorting, each restaurant ranks by the lowest price, highest dish rating or fastest ETA among its matching dishes. Original IDs break ties. HTTP pagination follows ranking and counts restaurants, so a page never splits a group.

## Data model

The current model lives in memory. Zod schemas define the accepted JSON structure. Names such as `restaurant_id` match the source files.

| Record | Identity and fields | Relationship or purpose |
| --- | --- | --- |
| Restaurant | String `id`, name, city, cuisine, description, coordinates, rating, hours, open flag and price band | One restaurant can have many dishes. Descriptions are untrusted text. |
| Dish | String `id`, `restaurant_id`, name, `veg_type`, Jain flag, spice level, allergen labels, price, preparation time and rating | Each dish references an existing restaurant. IDs retain leading zeros. |
| Dietary profile | Diet and an array of excluded allergen labels | Input to the policy. An intent profile adds a city and an optional budget. |
| Sample intent | Numeric `id`, profile and request text | The validation loader checks `expect` and discards it. Search works without the intent file. |
| Search result | `locationSource` and restaurant groups, each containing matching dishes with `totalPrice` and `etaMinutes` | Each total covers the requested portions of one dish. |
| Policy decision | `allowed`, plus a reason when blocked and a list of conflicts for allergen rejections | A result computed from one dish and profile. |

For PostgreSQL, the proposed primary keys are the original restaurant and dish IDs. A foreign key would enforce the same restaurant reference check as the loader. A future cart would contain line items with dish IDs and quantities. A confirmed order would keep a snapshot of item prices so later menu changes cannot rewrite order history. These tables and migrations remain planned.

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
| Validate JSON once before listening | Each request uses the same in-memory catalogue. Invalid data fails startup. | Data changes require a restart. A later database repository can fetch current rows. |
| Use strict TypeScript and Zod | TypeScript checks program code. Zod checks data that arrives at runtime. | New dataset versions may require schema changes, especially for new labels and counts. |
| Store seen IDs in sets | Detects duplicates and checks references in a single pass over each collection on average | Uses extra memory proportional to the number of IDs. |
| Keep the policy deterministic | Each rejection has a reason that can be reproduced in a unit test | The rules depend on structured labels and explicit diet definitions. |
| Estimate delivery locally | City-only profiles work offline with repeatable results. Real coordinates take priority. | Restaurant distribution affects the fallback point. A fixed speed cannot model roads or traffic. |
| Filter each dish before grouping | Every result has at least one dish satisfying all constraints at once. | A full menu scan is appropriate for 3,000 dishes. Larger catalogues may need database filtering. |
| Use real local records in tests | Verifies the exact competition IDs and data relationships | Tests require the official v1 files on each machine. |
| Plan SSE for progress updates | A server can stream status to the browser over HTTP | Client actions still need separate requests. Reconnect handling is future work. |
