# Twiggy Genie architecture

## Implemented scope

The local Node.js process supports full dataset validation and Phase 2 dish search. The search command calls shared TypeScript services. The HTTP server, database, MCP server, agent and order flow remain planned.

## System design

The upper group shows the code available today. The lower group is the proposed ordering system. Dotted arrows show how future components would reuse the existing code.

```mermaid
flowchart TB
  subgraph current["Implemented"]
    files["Restaurants and dishes"] --> loader["Validated menu"]
    loader --> cli["Validation CLI"]
    samples["Sample intents"] --> validation["Validate and discard expected outcomes"]
    validation --> cli
    loader --> search["Menu search"]
    input["Search CLI"] --> search
    search --> policy["Diet and allergen policy"]
    search --> pricing["Portion pricing and limits"]
    search --> delivery["Destination and ETA"]
    search --> results["Matching dishes by restaurant"]
  end

  subgraph planned["Planned — future phases"]
    ui["React, Vite and Tailwind CSS"] -->|HTTP requests| api["Express API"]
    api -->|Server-Sent Events| ui
    api --> agent["Agent and MCP client"]
    agent <-->|Tool requests and responses| llm["LLM"]
    agent <-->|Official MCP TypeScript SDK| mcp["MCP tool server"]
    mcp --> commerce["Commerce service"]
    api -->|Explicit order confirmation| commerce
    commerce --> prisma["Prisma ORM"]
    prisma --> db[("PostgreSQL")]
    seed["Catalogue import"] --> prisma
  end

  loader -.->|Validated restaurants and dishes| seed
  commerce -.->|Find eligible dishes| search
  commerce -.->|Recheck restrictions| policy
  commerce -.->|Recalculate price| pricing
  commerce -.->|Refresh estimate| delivery
```

### Current data flow

1. `loadMenu()` reads restaurants and dishes. Zod checks field types, counts, ranges and labels. The loader then checks city coverage, ID uniqueness and references. Only the separate `loadCatalogue()` path reads `intents.json` for validation.
2. `searchMenu(menu, profile, filters)` validates the request. It adds request-specific exclusions to the profile restrictions. Invalid inputs fail before searching.
3. `resolveDestination()` prefers the supplied latitude and longitude. For a city-only profile it averages all restaurant latitudes and longitudes in that city before filtering. This estimate stays fixed across dietary, budget and availability changes for the same v1 data.
4. The service indexes open restaurants in the profile city by ID. For each dish, it finds the parent restaurant and calls `checkDish()`. A declared allergen wins over a diet mismatch. The same dish must also meet the inclusive spice range.
5. `calculatePrice()` multiplies whole rupees by quantity. `fitsBudget()` enforces the profile budget and price filters together. `estimateEtaMinutes()` adds preparation time to travel minutes rounded up at an assumed 20 km/h using Haversine distance. The result must be at most `maxEtaMinutes` when provided.
6. Only a passing dish creates or extends a restaurant group. A second map keeps one group per restaurant. The two maps allow a single scan of the dishes. The output includes matched dishes, totals, ETAs and the location source. Restaurant descriptions are omitted.

Future MCP and web handlers should pass authoritative menu records and validated user inputs through the same services. At checkout, they should recompute decisions and totals from current records before accepting an order.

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

1. The browser sends a request to Express over HTTP. The API validates input and streams progress back through Server-Sent Events (SSE).
2. The agent asks a tool-calling language model to interpret the user's request. A Model Context Protocol (MCP) client sends validated tool arguments to the MCP server.
3. The commerce service looks up authoritative dish records and the user's validated restrictions. It applies the policy to search results and checks again before cart changes and checkout. Model-generated text cannot grant permission to bypass a restriction.
4. Before creating an order, the service would verify that the restaurant is open, recompute the total and require explicit confirmation of the current cart. Database transactions would protect the final write.

## Trust boundaries

- Treat restaurant descriptions as plain data. Keep them out of instructions and tool authorization. A future UI should render descriptions as escaped text.
- Keep sample intents and their expected outcomes outside the production catalogue import and model context. Future evaluations should compare outcomes only after the run.
- The search service validates profiles and filters at runtime using strict Zod objects. Unknown labels and unrecognised fields fail validation. A future agent should clarify ambiguous restrictions.
- The decision covers declared labels only. A dish passing this check says nothing about unlisted ingredients, kitchen practices, stock or restaurant availability.

## Engineering trade-offs

| Choice | Benefit | Cost or limit |
| --- | --- | --- |
| Read JSON synchronously for local validation | Easy to trace from a file to a validation error | Blocks the process during loading. A future API should import once and query stored records. |
| Use strict TypeScript and Zod | TypeScript checks program code. Zod checks data that arrives at runtime. | New dataset versions may require schema changes, especially for new labels and counts. |
| Store seen IDs in sets | Detects duplicates and checks references in a single pass over each collection on average | Uses extra memory proportional to the number of IDs. |
| Keep the policy deterministic | Each rejection has a reason that can be reproduced in a unit test | The rules depend on structured labels and explicit diet definitions. |
| Estimate delivery locally | City-only profiles work offline with repeatable results. Real coordinates take priority. | Restaurant distribution affects the fallback point. A fixed speed cannot model roads or traffic. |
| Filter each dish before grouping | Every result has at least one dish satisfying all constraints at once. | A full menu scan is appropriate for 3,000 dishes. Larger catalogues may need database filtering. |
| Use real local records in tests | Verifies the exact competition IDs and data relationships | Tests require the official v1 files on each machine. |
| Plan SSE for progress updates | A server can stream status to the browser over HTTP | Client actions still need separate requests. Reconnect handling is future work. |
