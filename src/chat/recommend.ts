import { randomUUID } from "node:crypto";
import type { Identity } from "../auth/service.js";
import { stricterDiet } from "../auth/profile.js";
import type { Call, Choice, Emit, MatchInfo, Output, Receipt } from "./contracts.js";
import type { Filters } from "./plan.js";

export type Preferences = Pick<Identity["user"]["profile"], "diet" | "allergens" | "budget">;
type Reason = NonNullable<Output<"search_restaurants">["emptyReason"]>;
const explanations: Record<Reason, string> = {
  VENUE: "I couldn't find that restaurant in your delivery city. Which other restaurant would you like?",
  CLOSED: "The matching restaurant is closed. Would you like to try another restaurant?",
  CUISINE: "I found no open restaurant for that cuisine here. Which other cuisine would you like?",
  DISH: "I couldn't find that dish on the matching open menus. What else would you like to try?",
  ALLERGEN: "Every matching dish lists an allergen you've excluded. Would you like to try a different dish?",
  DIET: "The matching dishes don't fit your diet. Which alternative would you prefer?",
  BUDGET: "The requested portions don't fit the spending limit. Would you like to try a cheaper dish?",
  ETA: "No eligible match meets that delivery time. Which other dish should I check?",
  COMBINATION: "No dish meets the full combination of filters. Which preference would you like to change?",
};
function receipt(found: Output<"search_restaurants">, filters: Filters, profile: Preferences): Receipt | undefined {
  if (!found.decision) return;
  const cap = found.priceLimit ?? profile.budget;
  return { ...found.decision, revision: randomUUID(), cap, minutes: filters.maxEtaMinutes,
    quantity: filters.quantity, canRaise: cap < profile.budget };
}

export type List = {
  revision: string; items: Choice[]; filters: Filters;
  pickReason?: string;
  replace?: { dishId: string; version: number };
  next?: { remaining: Choice[]; pages: number; info: MatchInfo; decision: Receipt | undefined };
};

function explicitConflict(filters: Filters, profile: Preferences) {
  const dish = filters.dishName ?? "";
  for (const label of profile.allergens) {
    const name = label.replace("_", " ");
    const ingredient = label === "peanut" ? "peanuts?|moongfali" : name + "s?";
    if (new RegExp("\\b(?:" + ingredient + ")\\b").test(dish)) {
      return { reason: "ALLERGEN", text: "Your profile excludes " + name +
        ". I won’t add a dish containing it. Which alternative should I check?" };
    }
  }
  if (profile.diet !== "nonveg" && (filters.diet === "nonveg" || /\b(chicken|mutton|fish|prawns?|beef|lamb|pork)\b/.test(dish))) {
    return { reason: "DIET", text: "That request includes meat or seafood, which conflicts with your " +
      profile.diet + " diet. Would you like to try a vegetarian dish?" };
  }
}

function recommend(item: Choice, f: Filters, info: MatchInfo) {
  const requirements = [
    f.diet, f.cuisine,
    f.minSpiceLevel !== undefined && "spice ≥ " + f.minSpiceLevel,
    f.maxSpiceLevel !== undefined && "spice ≤ " + f.maxSpiceLevel,
    f.priceBelow === info.priceLimit + 1 ? "under ₹" + f.priceBelow : "up to ₹" + info.priceLimit,
    f.maxEtaMinutes && "within " + f.maxEtaMinutes + " min",
    f.excludeAllergens?.length && "excluding " + f.excludeAllergens.join(", "),
  ].filter(Boolean).join(" · ");
  const ranking = { fastestDelivery: "delivery time", lowestPrice: "price", highestRating: "dish rating" };
  return "I found " + info.restaurants + " matching restaurant" + (info.restaurants === 1 ? "" : "s") + " for " + requirements +
    ". My pick for " + ranking[info.sort] + " is " + item.name + " at " + item.restaurant +
    ". " + item.quantity + " × ₹" + item.price + " · " + item.etaMinutes + " min · " + item.rating +
    "/5 · spice " + item.spice_level + "/5 · " + item.veg_type + ".";
}

// Keep a bounded set of eligible results. Each new page has its own selection revision.
export async function recommendations(input: Filters, profile: Preferences, call: Call, emit: Emit, previous?: List) {
  const filters: Filters = {
    ...input, diet: stricterDiet(profile.diet, input.diet),
    excludeAllergens: [...new Set([...profile.allergens, ...input.excludeAllergens ?? []])],
  };
  const conflict = explicitConflict(input, profile);
  if (conflict) {
    emit({ type: "reply", code: "NO_MATCH", ...conflict });
    return;
  }
  let next = previous?.next;
  if (!next?.remaining.length) {
    if (previous) filters.page++;
    const found = await call("search_restaurants", { ...filters, dishLimit: 25, explain: true });
    const active = found.cartLimits;
    if (active?.diet) filters.diet = stricterDiet(filters.diet!, active.diet);
    if (active?.allergens) filters.excludeAllergens = [...new Set([...filters.excludeAllergens ?? [], ...active.allergens])];
    if (active?.maxEtaMinutes !== undefined) filters.maxEtaMinutes = Math.min(filters.maxEtaMinutes ?? Infinity, active.maxEtaMinutes);
    if (active?.minSpiceLevel !== undefined) filters.minSpiceLevel = Math.max(filters.minSpiceLevel ?? 0, active.minSpiceLevel);
    if (active?.maxSpiceLevel !== undefined) filters.maxSpiceLevel = Math.min(filters.maxSpiceLevel ?? 5, active.maxSpiceLevel);
    const decision = receipt(found, filters, profile);
    if (active && decision) {
      const cap = Math.min(profile.budget, active.budget ?? Infinity, active.maxPrice ?? Infinity,
        (active.priceBelow ?? Infinity) - 1);
      decision.canRaise = decision.cap < cap;
    }
    if (!found.restaurants.length) {
      const reason = found.emptyReason ?? "COMBINATION";
      if (reason === "DIET" && active?.diet && stricterDiet(profile.diet, active.diet) !== profile.diet && filters.diet === active.diet) {
        emit({ type: "reply", code: "NO_MATCH", reason, decision,
          text: "Your cart still has a " + filters.diet + " request. Choose a matching dish or clear the cart limits to start over. Your profile stays the same." });
        return;
      }
      emit({ type: "reply", code: "NO_MATCH", reason, decision, text: decision?.tradeoffs.length ? "No exact match. Here are the closest changes within your profile budget." : explanations[reason] });
      return;
    }
    // Give each restaurant two spots before showing the rest of its menu.
    const groups = found.restaurants.map(r => r.dishes.map(d => ({
      ...d, restaurant: r.name, restaurantId: r.id, quantity: filters.quantity,
    })));
    const remaining = [...groups.flatMap(g => g.slice(0, 2)), ...groups.flatMap(g => g.slice(2))];
    const info = {
      restaurants: found.pagination.total, priceLimit: found.priceLimit ?? profile.budget,
      sort: filters.sortBy ?? "fastestDelivery", minSpice: filters.minSpiceLevel,
      maxSpice: filters.maxSpiceLevel, maxEta: filters.maxEtaMinutes, more: false,
    };
    next = { remaining, decision, pages: found.pagination.totalPages, info };
  }
  const items = next.remaining.splice(0, 6);
  const revision = randomUUID();
  const info = { ...next.info, more: next.remaining.length > 0 || filters.page < next.pages };
  emit({ type: "reply", code: "MATCHES", decision: next.decision, text: previous
    ? "Here are more eligible options. Use the numbers on this page." : recommend(items[0]!, filters, info) });
  emit({ type: "choices", revision, items, swap: false, info });
  return { revision, items, filters, next };
}
