import "../src/config.js";
import { adapters } from "../src/chat/providers.js";
import { quotas, Router } from "../src/chat/router.js";
import { plan, type Plan } from "../src/chat/plan.js";

// Synthetic inputs only. No account, database connection, MCP client or approval.
const cases = [
  { text: "I would love a quick dosa under 300", dish: "dosa", sort: "fastestDelivery" },
  { text: "Mujhe sabse sasta paneer chahiye", dish: "paneer", sort: "lowestPrice" },
];
function matches(intent: Plan, item: typeof cases[number]) {
  return intent.kind === "search" && intent.filters.dishName === item.dish &&
    intent.filters.sortBy === item.sort && (item !== cases[0] || intent.filters.priceBelow === 300);
}
async function main() {
  const flags = process.argv.slice(2);
  const selection = flags.filter(flag => flag.startsWith("--provider="));
  if (selection.length > 1 || flags.some(flag =>
    !["--live", "--compare", "--provider=gemini", "--provider=groq"].includes(flag))) {
    console.log("No requests sent. Choose --provider=gemini or --provider=groq, or omit for both.");
    process.exitCode = 1;
    return;
  }
  if (process.env.LLM_ENABLED !== "true" || !flags.includes("--live")) {
    console.log("No requests sent. Opt in with LLM_ENABLED=true and --live after checking the selected free plan.");
    process.exitCode = 1;
    return;
  }
  const providers = adapters(process.env);
  const prompts = cases.slice(0, flags.includes("--compare") ? 2 : 1);
  const caps = quotas(process.env);
  let calls = 0;
  for (const vendor of ["gemini", "groq"] as const) {
    if (selection.length && selection[0] !== "--provider=" + vendor) continue;
    const provider = providers[vendor];
    if (!provider) {
      console.log(vendor, "unavailable. Check key and model settings.");
      process.exitCode = 1;
      continue;
    }
    const router = new Router({ [vendor]: provider }, caps);
    for (const [i, item] of prompts.entries()) {
      if (calls >= Math.min(caps.userMinute, caps.userDay)) {
        console.log("Per-user cap reached. Stopping.");
        process.exitCode = 1;
        return;
      }
      const { intent, receipt } = await router.choose(item.text, "synthetic", false, new AbortController().signal);
      calls += receipt.attempts;
      console.log({ vendor, sample: i + 1, route: receipt.route, ms: receipt.duration, attempts: receipt.attempts,
        tokens: receipt.tokens ?? "unknown", reason: receipt.route === vendor ? undefined : receipt.reason,
        rulesMatch: matches(plan(item.text), item), remoteMatch: receipt.route === vendor && matches(intent, item) });
      if (receipt.route !== vendor || !matches(intent, item)) process.exitCode = 1;
      if (receipt.reason === "refused") return;
      if (receipt.route !== vendor) break;
    }
  }
}
main().catch(() => { console.error("Planning check failed. Details withheld."); process.exitCode = 1; });
