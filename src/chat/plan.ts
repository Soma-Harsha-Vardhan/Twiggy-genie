import { foodSpelling, question } from "./questions.js";
import { normalize, numbers } from "./normalize.js";
import { z } from "zod";
import { searchInput } from "../mcp/schemas.js";
import type { Constraints } from "../commerce/rules.js";

// Approval is deliberately absent from the planner's vocabulary.
const target = z.int().min(1).max(25).optional();
export const planSchema = z.discriminatedUnion("kind", [
  z.strictObject({kind:z.literal("insight"),topic:z.enum(["detail","budget","compare"]),index:target}),
  z.strictObject({ kind: z.literal("search"), filters: searchInput, pick:z.enum(["balanced","comfort","filling"]).optional(), context:z.enum(["refine","search"]).optional() }),
  z.strictObject({kind:z.literal("guide"),text:z.string().max(360)}),
  z.strictObject({ kind: z.literal("whatIf"), field: z.enum(["money", "time"]), amount: z.int().positive().max(10000) }),
  z.strictObject({ kind: z.enum(["why", "savings"]) }),
  z.strictObject({ kind: z.literal("ask"), question: z.string().max(160), portionSearch: searchInput.optional() }),
  z.strictObject({ kind: z.literal("select"), index: target }),
  z.strictObject({ kind: z.literal("set"), index: target, quantity: z.int().min(1).max(20) }),
  z.strictObject({ kind: z.literal("remove"), index: target }),
  z.strictObject({ kind: z.literal("swap"), index: target, name: z.string().max(60).optional(), mode: z.enum(["cheaper", "milder"]) }),
  z.strictObject({ kind: z.enum(["decline", "clear", "view", "review", "track", "cancel", "menu", "more", "alternatives"]) }),
]);
export type Plan = z.infer<typeof planSchema>;
export type Filters = z.output<typeof searchInput>;
export type Planner = (text: string) => unknown;

const cuisines = ["south indian", "north indian", "chinese", "street food", "healthy", "seafood", "desserts"];
const ask = (question: string) => ({ kind: "ask" as const, question });
const clarify = () => ask("Which dish or cuisine would you like?");

function rules(raw: string): unknown {
  let text = normalize(raw);
  const greetingRemoved = text.replace(/^(?:hey|hi|hello)(?: genie)?[, ]+/, "").replace(/^genie[, ]+/, "");
  const conversational = question(text) ?? question(greetingRemoved);
  if(conversational)return conversational;
  if (/^(?:optimise|optimize|save on|check savings for) (?:my |the )?cart[.!?]?$/.test(text)) return { kind: "savings" };
  if (/^why(?: this dish| this| did you (?:choose|recommend|pick) (?:this|that|it))?[?]?$/.test(text)) return { kind: "why" };
  const money = text.match(/^what if i (?:increase|raise) (?:my |the )?budget by ₹?\s*(\d+)(?: rupees)?\??$/);
  const time = text.match(/^what if i (?:can )?wait (?:another |an extra )?(\d+) (?:more )?minutes?\??$/);
  if (money || time) return { kind: "whatIf", field: money ? "money" : "time", amount: Number((money ?? time)![1]) };
  if (/^(?:show (?:me )?alternatives|other options|kuch aur dikhao)$/.test(text)) return { kind: "alternatives" };
  if (/^(?:show more|more|next|next page|aur dikhao)$/.test(text)) return { kind: "more" };
  if (/^(?:order mat karo|nahi[,\s]+rehne do|do not (?:order|place(?: the)? order)|cancel checkout)$/.test(text)) return { kind: "decline" };
  if (/^(?:thoda kam spicy|thoda kam teekha|isse sasta dikhao)$/.test(text)) {
    return { kind: "swap", mode: text.includes("sasta") ? "cheaper" : "milder" };
  }
  if (/^(no|no thanks|decline|stop|nahi+n?|nahin|mat karo|rehne do|cancel preview|no thanks please)$/.test(text)) return { kind: "decline" };
  if (/^(yes|confirm|approve|haan|ha|ok|okay|place order|don't|do not|nahi|mat)\b/.test(text)) {
    return ask("Nothing placed. Would you like to review your cart? Use the exact amount button to approve.");
  }
  if (/^(review|preview|checkout|check out|review order|preview order|review cart|order dikhao)$/.test(text)) return { kind: "review" };
  if (/^(view cart|cart|show cart|cart dikhao)$/.test(text)) return { kind: "view" };
  if (/^(clear cart|empty cart|cart khali karo)$/.test(text)) return { kind: "clear" };
  if (/^(show )?(the )?menu$/.test(text)) return { kind: "menu" };
  if (/^(track( my)?( order)?|order status|status|order kahan hai)$/.test(text)) return { kind: "track" };
  if (/^cancel (my )?order$/.test(text)) return { kind: "cancel" };
  const named = text.match(/^(?:swap|replace) (?:the )?([a-z ]{2,60}?) (?:for|with) (?:something )?(milder|less spicy|cheaper)$/);
  if (named && !["it", "item"].includes(named[1]!)) {
    return { kind: "swap", name: named[1], mode: named[2] === "cheaper" ? "cheaper" : "milder" };
  }
  if (/^(?:swap|replace)$/.test(text)) return ask("Which cart item would you like to replace?");
  // Only strip courtesy words and ordinal suffixes on an entire selection.
  const pick = text.match(/^(?:please )?(?:(?:add|select|choose|take|option|i want|get me) )?(?:the )?(first|second|third|fourth|fifth|sixth|[1-6](?:st|nd|rd|th)?)(?: one| option| dish)?(?:,? please)?$/);
  if (pick) text = pick[1]!.replace(/^(\d)(?:st|nd|rd|th)$/, "$1");
  const filters: z.input<typeof searchInput> = {};
  // Narrative origins aren't restaurant filters. Keep the rest of the sentence for limit extraction.
  text=text.replace(/\b(?:just )?(?:came |got |coming )?back from (?:college|class|school|work|office|the gym|campus)\b/g," ")
    .replace(/\bno (?:more )?(biryani|dosa|noodles|chaat|rice|paneer|idli|pav|vada|upma|paratha)\b/g,"skip $1");
  const venue = text.match(/\bfrom\s+([^,]+?)(?=,|$|\s+(?:under|below|without|no|in|within|for|up to|(?:with )?(?:quantity|qty))\b)/);
  if (venue) {
    filters.restaurantName = venue[1]!.trim();
    text = text.replace(venue[0], "").replace(/whatever they recommend/g, "");
  }
  const searchText = text;
  text = numbers(text);
  const set = text.match(/^(?:make it|make that|set quantity|set it|quantity|isko|(?:make|set) item (\d+))(?: to)? (\d+)(?: karo)?$/)
    ?? text.match(/^(?:(?:item )?(\d+) ko )?(\d+) karo$/);
  if (set) return { kind: "set", index: set[1] ? Number(set[1]) : undefined, quantity: Number(set[2]) };
  const selection = text.match(/^(?:(?:add|select|choose|take|option) )?(?:the )?(\d+)(?: wala| add karo)?$/);
  if (selection || /^(add it|add that|add to cart|yeh add karo)$/.test(text)) {
    return { kind: "select", index: selection ? Number(selection[1]) : undefined };
  }
  const remove = text.match(/^remove(?: item)?(?: (\d+)| it)?$/);
  if (remove) return { kind: "remove", index: Number(remove[1]) || undefined };
  const swap = text.match(/^(?:swap|replace|find|something|make it)?\s*(?:item (\d+) )?(?:with |for )?(?:something )?(cheaper|milder|less spicy|sasta|kam teekha)(?: option)?$/);
  if (swap) return { kind: "swap", mode: /cheaper|sasta/.test(swap[2]!) ? "cheaper" : "milder", index: Number(swap[1]) || undefined };

  text = searchText.replace(/^(?:(?:hey|hi|hello)(?: genie)?|genie)[, ]+/, "");
  const meal = text.match(/\b(?:breakfast|lunch|dinner|evening snack|snack|late night)\b/);
  if(meal) {
    text = text.replace(/^(?:(?:it's|its|it is|time for)\s+)?(?:breakfast|lunch|dinner|evening snack|snack|late night)\b(?:\s*time\b)?(?:\s+(?:now|already|today))?[, ]*/, "")
      .replace(/^(?:i(?:'m| am) hungry|i(?:'m| am) starving|(?:it's|its|it is) time for)[, ]+/, "")
      .replace(/\b(?:right now|now|something good|something tasty|something nice|something delicious)\b/g, " ")
      .replace(/\s+/g," ").trim();
    text=text.replace(/^(?:what (?:do you recommend|should i (?:eat|have|get)|can i (?:get|eat|order))|(?:can you |please )?(?:recommend|suggest)(?: me)?)\s+/,"")
      .replace(/\b(?:for |at )?(?:breakfast|lunch|dinner|evening snack|snack|late night)\b/g," ")
      .replace(/\b(?:ideas|recommendations|today|today's)\b/g," ").trim();
    filters.sortBy=/breakfast|snack/.test(meal[0])||/\bfastest\b/.test(text)?"fastestDelivery":"highestRating";
  }
  text = foodSpelling(text)
    .replace(/\b(?:(?:with|having|by|of|that is) (?:a )?)?(?:high(?:est|ly)?|top|best|well|great|good)[ -](?:ratings?|rated|reviews?|reviewed)\b/g,"top rated")
    .replace(/^(?:could you |can you |please )?(?:recommend|suggest|show|find) (?:me )?(?:some |a )?/,"")
    .replace(/^(?:what (?:do you recommend|can i (?:eat|get|order))|how about|i feel like|i am in the mood for) /,"")
    .replace(/^(?:what is|what's|whats) (?:a |an )?(?=[a-z])/,"");
  text = numbers(text);
  text = text.replace(/\b(?:within |in |under |at most |less than )?(\d+) (?:minutes?|mins?)\b(?: mein| ke andar)?/g, (_, n) => {
    filters.maxEtaMinutes = Math.min(filters.maxEtaMinutes ?? Infinity, Number(n));
    return " ";
  });
  text = text.replace(/(?:under|below|less than|se kam)\s*(?:rs\.?|₹)?\s*(\d+)|(?:₹|rs\.?)?\s*(\d+)\s*(?:rupees? )?se kam/g, (_, a, b) => {
    filters.priceBelow = Math.min(filters.priceBelow ?? Infinity, Number(a ?? b));
    return " ";
  });
  text = text.replace(/(?:at most|up to|within|budget|maximum|max)\s*(?:rs\.?|₹)?\s*(\d+)|(?:₹|rs\.?)?\s*(\d+)\s*(?:rupees? )?(?:tak|ke andar)/g, (_, a, b) => {
    filters.maxPrice = Math.min(filters.maxPrice ?? Infinity, Number(a ?? b));
    return " ";
  });
  text = text.replace(/\bbina (moongfali|peanuts?|soy|dairy|eggs?|gluten|shellfish) ke\b/g, "without $1")
    .replace(/\bnahi hona chahiye\b/g, "nahi").replace(/\bveg hi\b/g, "veg")
    .replace(/\b(peanuts?|gluten|soy|dairy|eggs?|shellfish) ki allergy hai\b/g, "$1 allergy");
  const excluded = new Set<NonNullable<Filters["excludeAllergens"]>[number]>();
  const labels = "peanuts?|tree[ _-]nuts?|gluten|dairy|soy|eggs?|shellfish|moongfali";
  const exclusion = new RegExp(String.raw`\b(?:no|without|avoid|allergic to|allergy to|bina)\s+((?:${labels})(?:\s*(?:and|,|aur)\s*(?:${labels}))*)\b|\b(${labels})(?:[- ]free| nahi| mat dalna| allergy)\b`, "g");
  text = text.replace(exclusion, (_, list, single) => {
    for (const label of (list ?? single).split(/\s*(?:and|,|aur)\s*/)) {
      excluded.add(label === "moongfali" ? "peanut" : label.replace(/s$/, "").replace(/[ -]/g, "_"));
    }
    return " ";
  });
  if (excluded.size) filters.excludeAllergens = [...excluded];
  text = text.replace(/\b(?:kam teekha|less spicy|not spicy)\b/g, "mild");
  if (/\b(no|without|allerg\w*|avoid|free|except|bina|nahi|not|vegan|halal|nuts?|sugar|lactose|low|less|under|below)\b|[₹.]/.test(text)) {
    return ask("Which exact restriction should I check? Please use a listed allergen or a whole-rupee limit.");
  }
  text = text.replace(/\s+/g, " ").trim();
  // Remove a leading request phrase only after checking commands and restrictions.
  // This cannot turn a search into a selection or checkout action.
  text = text.replace(/^(?:please[ ,]+)?(?:(?:can|could|would) you (?:please )?)?(?:show me|find me|bring me|get me|i need|i want|(?:can|could|may) i (?:get|have|order))\s+/, "");
  // Keep standalone "quantity 2" as a cart edit. Here a quantity belongs to a dish search.
  const counts: number[] = [];
  text = text.replace(/\b(?:with\s+)?(?:quantity|qty)\b(?:\s+(?:of|is))?(?:\s*=?\s*(\d+)\b(?:\s+portions?\b)?)?/g,
    (_, count) => {
      counts.push(Number(count));
      return " ";
    }).trim();
  const quantity = text.match(/\bfor (\d+)\b(?: (?:people|persons|guests|diners)\b)?|^(?:(?:(?:can|could|would) you )?(?:please )?(?:order(?: me)?|get me|bring me|add|i want|i would like|can i have|can i get|mujhe) )?(\d+)\s+(?:portions? of )?/);
  if (quantity) {
    counts.push(Number(quantity[1] ?? quantity[2]));
    text = text.replace(quantity[0], " ");
  }
  const needsCount = counts.some(n => !Number.isInteger(n) || n < 1 || n > 20 || n !== counts[0]);
  if (!needsCount && counts.length) filters.quantity = counts[0]!;
  if (/\d/.test(text)) return ask("How many portions do you want, from 1 to 20?");
  if (/\bjain\b/.test(text)) filters.diet = "jain";
  else if (/\bveg(?:etarian)?\b/.test(text.replace(/non[- ]veg/g, ""))) filters.diet = "veg";
  else if (/\beggetarian\b/.test(text)) filters.diet = "eggetarian";
  else if (/\bnonveg\b/.test(text)) filters.diet = "nonveg";
  if (/\bmild\b/.test(text) && /\b(?:spicy|teekha|teekhi|tikha)\b/.test(text)) return ask("Mild or spicy?");
  if (/\bmild\b/.test(text)) filters.maxSpiceLevel = 2;
  else if (/\b(?:spicy|teekha|teekhi|tikha)\b/.test(text)) filters.minSpiceLevel = 4;
  if (/\b(?:cheapest|cheap|affordable|sasta|sasti|lowest price)\b/.test(text)) {
    filters.sortBy = "lowestPrice";
    text = text.replace(/\b(?:cheap|affordable|sasti|sabse)\b/g, " ");
  }
  text = text.replace(/\b(?:craving|i would like|i would love|options|dish(?:es)?)\b/g, " ");
  if (/\b(?:top rated|highest rated|best rated)\b/.test(text)) filters.sortBy = "highestRating";
  text = text.replace(/\bdessert\b/g, "desserts");
  for (const cuisine of cuisines) {
    if (text.includes(cuisine)) {
      filters.cuisine = cuisine;
      text = text.replace(cuisine, "");
      break;
    }
  }
  text = text.replace(/\b(?:find me|find|i am|i eat|only|i prefer|i need|strictly|should be|must be|bring me|delivered|deliver|arriving|please|that can|it should|it must|show me|order me|something|which|gets here|to me|less than|within|is|ready|with delivery|can you)\b/g, " ")
    .replace(/\b(dosa|idli|samosa|biryani|paratha|burger|pizza)s\b/g, "$1")
    .replace(/[,!?]/g, " ").replace(/\b(?:non[- ]?veg|vegetarian|veg(?! (?:dum biryani|manchurian|hakka noodles))|eggetarian|jain|mild|spicy|teekha|teekhi|tikha|cheapest|sasta|fastest|lowest price|top rated|highest rated|best rated|for the office|i am|i want|get me|order|show me|find|suggest|recommend|please|some|something|nice|good|food|light|lunch|dinner|breakfast|meal|that|arrives?|in|within|delivery|and|a|an|the|mujhe|kuch|khana|dikhao|chahiye|mein|me|aur|rupees?)\b/g, " ")
    .replace(/\s+/g, " ").trim();
  if (text.length > 0) filters.dishName = text;
  if (needsCount) {
    const prompt = ask("How many portions do you want, from 1 to 20?");
    return filters.dishName || filters.cuisine || filters.restaurantName
      ? { ...prompt, portionSearch: filters } : prompt;
  }
  if (!Object.keys(filters).length && !/fastest/i.test(raw)) {
    return /\bkuch\b/.test(raw) ? ask("Kaunsa khana chahiye?") : clarify();
  }
  return { kind: "search", filters: { sortBy: "fastestDelivery", ...filters } };
}

export function plan(text: string, planner: Planner = rules): Plan {
  let candidate: unknown;
  try { candidate = planner(text); }
  catch { return clarify(); }
  const parsed = planSchema.safeParse(candidate);
  if (planner !== rules && parsed.success && parsed.data.kind !== "search") return clarify();
  return parsed.success ? parsed.data : ask("Could you rephrase that with a dish and a quantity from 1 to 20?");
}

// A new discovery request is independent. Short adjustments like "under 200"
// or "without dairy" still narrow the last list.
export function refinesSearch(filters: Filters, raw: string) {
  const text = normalize(raw);
  if (/\b(those|these|same options)\b/.test(text)) return true;
  if (filters.dishName || filters.cuisine || filters.restaurantName) return false;
  if (/\b(order|something|kuch|mujhe|craving|find|recommend|suggest|show me|i want|get me|food|meal|lunch|dinner|breakfast|options|dish(?:es)?)\b/.test(text)) return false;
  // Standalone descriptions ("spicy under ...") also appear on the starter chips.
  return !/^(?:vegetarian |veg |jain |eggetarian )?(?:spicy|mild|teekha|tikha)\b/.test(text)
    || !(filters.priceBelow || filters.maxPrice || filters.maxEtaMinutes);
}

// Search filters apply to a candidate. Persist applicable order limits on the entire cart.
export function limits(filters: Filters): Constraints {
  const { diet, excludeAllergens, minSpiceLevel, maxSpiceLevel, priceBelow, maxPrice, maxEtaMinutes } = filters;
  return { diet, allergens: excludeAllergens, minSpiceLevel, maxSpiceLevel, priceBelow, maxPrice, maxEtaMinutes };
}
