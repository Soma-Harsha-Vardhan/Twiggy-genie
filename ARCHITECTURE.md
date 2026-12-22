# Twiggy Genie architecture

## Phase 1 boundary

The current implementation runs in a local Node.js process. The catalogue loader validates three JSON arrays. The policy makes one decision per dish and dietary profile. The CLI validates data, and tests exercise both modules. No server or persistent store runs in Phase 1.

## System design

The upper group shows the code available today. The lower group is the proposed ordering system. Dotted arrows show how future components would reuse the existing code.

```mermaid
flowchart TB
  subgraph current["Phase 1 — implemented"]
    files["Official v1 JSON"] --> loader["Catalogue loader and Zod schemas"]
    loader --> cli["Validation CLI"]
    loader --> tests["Automated tests"]
    tests --> policy["Diet and allergen policy"]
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
  commerce -.->|Check each dish| policy
```

### Current data flow

1. `loadCatalogue()` selects the data directory and reads the three JSON files as UTF-8. The CSV files stay untouched.
2. `validateCatalogue()` parses the data with Zod. It rejects incorrect field types, counts, invalid values and unsupported labels. It then checks city coverage, ID uniqueness and dish references.
3. The validation CLI reports success or exits with code 1. Tests also call `validateCatalogue()` directly with modified copies to exercise failure paths.
4. `checkDish(dish, profile)` finds all overlapping allergen labels. It returns immediately on a conflict. Otherwise, `matchesDiet()` checks the dish category and Jain flag. The function has no file, network or database access.

## Data model

The current model lives in memory. Zod schemas define the accepted JSON structure. Names such as `restaurant_id` match the source files.

| Record | Identity and fields | Relationship or purpose |
| --- | --- | --- |
| Restaurant | String `id`, name, city, cuisine, description, coordinates, rating, hours, open flag and price band | One restaurant can have many dishes. Descriptions are untrusted text. |
| Dish | String `id`, `restaurant_id`, name, `veg_type`, Jain flag, spice level, allergen labels, price, preparation time and rating | Each dish references an existing restaurant. IDs retain leading zeros. |
| Dietary profile | Diet and an array of excluded allergen labels | Input to the policy. An intent profile adds a city and an optional budget. |
| Sample intent | Numeric `id`, profile, request text and `expect` object | Evaluation data. The loader checks the structure and leaves the expected outcome opaque to the policy. |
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
- The policy currently accepts typed, validated inputs. A future API must validate external profiles at runtime before calling it. Unknown allergen terms need clarification before matching.
- The decision covers declared labels only. A dish passing this check says nothing about unlisted ingredients, kitchen practices, stock or restaurant availability.

## Engineering trade-offs

| Choice | Benefit | Cost or limit |
| --- | --- | --- |
| Read JSON synchronously for local validation | Easy to trace from a file to a validation error | Blocks the process during loading. A future API should import once and query stored records. |
| Use strict TypeScript and Zod | TypeScript checks program code. Zod checks data that arrives at runtime. | New dataset versions may require schema changes, especially for new labels and counts. |
| Store seen IDs in sets | Detects duplicates and checks references in a single pass over each collection on average | Uses extra memory proportional to the number of IDs. |
| Keep the policy deterministic | Each rejection has a reason that can be reproduced in a unit test | The rules depend on structured labels and explicit diet definitions. |
| Use real local records in tests | Verifies the exact competition IDs and data relationships | Tests require the official v1 files on each machine. |
| Plan SSE for progress updates | A server can stream status to the browser over HTTP | Client actions still need separate requests. Reconnect handling is future work. |
