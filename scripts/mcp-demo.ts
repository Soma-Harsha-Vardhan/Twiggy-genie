import { createInterface } from "node:readline";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { z } from "zod";
import * as schema from "../src/mcp/schemas.js";

const high = process.argv.includes("--high-value");
const port = z.coerce.number().int().min(1).max(65535).parse(process.env.PORT || 3000);
const base = `http://127.0.0.1:${port}`;

async function demo() {
  const profile = { city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: high ? 5000 : 300 };
  const issued = await fetch(base + "/api/eval/token", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(profile),
  });
  if (!issued.ok) throw new Error();
  const { token } = z.strictObject({ token: z.string() }).parse(await issued.json());
  const headers = { Authorization: "Bearer " + token };
  const client = new Client({ name: "twiggy-demo", version: "1.0.0" });
  const input = createInterface({ input: process.stdin });
  const lines = input[Symbol.asyncIterator]();

  async function call<T extends z.ZodObject>(name: string, args: Record<string, unknown>, output: T) {
    console.log(`Calling ${name}`);
    const result = await client.callTool({ name, arguments: args });
    if (result.isError) throw new Error();
    return output.parse(result.structuredContent);
  }

  async function approve(amount: number, second = false) {
    console.log(`${second ? "Second approval" : "Place simulated order"} for INR ${amount}? Type YES to proceed.`);
    return (await lines.next()).value === "YES";
  }

  try {
    await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", base), { requestInit: { headers } }));
    console.log("Available tools", (await client.listTools()).tools.map((tool) => tool.name).join(", "));
    const limits = { minSpiceLevel: 4, maxEtaMinutes: 30 };
    const matches = await call("search_restaurants", {
      ...limits, priceBelow: 300, sortBy: "fastestDelivery",
    }, schema.searchOutput);
    const restaurant = matches.restaurants[0];
    const dish = restaurant?.dishes[0];
    if (!restaurant || !dish) throw new Error();
    const menu = await call("get_menu", { restaurantId: restaurant.id, limit: 25 }, schema.menuOutput);
    if (!menu.dishes.some((row) => row.id === dish.id && row.dietaryEligible)) throw new Error();
    console.log(restaurant.id, dish.id, dish.name, "unit INR", dish.price);
    const quantity = high ? Math.floor(2000 / dish.price) + 1 : 1;
    await call("add_to_cart", {
      dishId: dish.id, quantity, constraints: high ? limits : { ...limits, priceBelow: 300 },
    }, schema.cartOutput);
    const cart = await call("view_cart", {}, schema.cartOutput);
    console.log("Cart version", cart.cartVersion, "payable INR", cart.payable);
    const preview = await call("preview_order", {}, schema.previewOutput);
    console.table(preview.items);
    console.log("ETA minutes", preview.delivery.etaMinutes, "second approval", preview.requiresSecondConfirmation);
    if (!await approve(preview.payable)) return;
    let order = await call("place_order", { confirmationId: preview.confirmationId }, schema.placeOutput);
    if (order.status === "SECOND_CONFIRMATION_REQUIRED") {
      console.log(order.status);
      if (!await approve(order.payable, true)) return;
      order = await call("place_order", { confirmationId: order.confirmationId }, schema.placeOutput);
    }
    if (order.status !== "PLACED") throw new Error();
    const tracked = await call("track_order", { orderId: order.orderId }, schema.orderOutput);
    console.log("Order", tracked.orderId, tracked.status, "payable INR", tracked.payable);
  } finally {
    input.close();
    await client.close().catch(() => {});
    const logout = await fetch(base + "/api/auth/logout", { method: "POST", headers });
    if (!logout.ok) throw new Error();
  }
}

demo().catch(() => {
  console.error("MCP demo failed. Check server availability and order history before retrying.");
  process.exitCode = 1;
});
