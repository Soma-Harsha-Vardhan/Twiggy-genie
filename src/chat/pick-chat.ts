import type { Call, Cart, Choice } from "./contracts.js";
import { tighten } from "../commerce/rules.js";
import { limits, type Filters } from "./plan.js";
import { normalize } from "./normalize.js";
import { foodSpelling } from "./questions.js";
import { decide, families, type Mood } from "./pick.js";
import { projectWords } from "./intent.js";

const veto = new RegExp(
  "\\b(?:(?:bored|tired|sick) of (?:eating |having )?|anything (?:but|except) |other than |no more |skip |avoid |no )" +
    "(?:(?:hyderabadi|chicken|egg|mutton|veg|paneer|dum|masala|lemon|fried|hakka|mysore) )*(" +
    families.join("|") +
    ")\\b",
  "g",
);

export function preference(raw: string) {
  const text = foodSpelling(normalize(raw));
  const skip: string[] = [];
  const remaining = text.replace(veto, (_, family: string) => {
    skip.push(family);
    return " ";
  });
  const personal =
    /\b(?:pick for me|choose for me|in my place|would you (?:personally )?(?:choose|pick)|decide for me)\b/.test(
      text,
    );
  const mood: Mood | undefined = /\b(?:comfort|bad day)\b/.test(text)
    ? "comfort"
    : /\b(?:filling|hearty|starving|extremely hungry)\b/.test(text)
      ? "filling"
      : personal || skip.length
        ? "balanced"
        : undefined;
  return { mood, skip, personal, target: projectWords(remaining).dish };
}

// The official catalogue has 20 restaurants per city and 25 dishes per restaurant.
export async function pickFromMenu(filters: Filters, cart: Cart, call: Call, mood: Mood, skip: string[]) {
  const caps = tighten(cart.constraints, limits(filters));
  const remaining = Math.min(
    cart.remaining,
    (caps.priceBelow ?? Infinity) - 1 - cart.payable,
    (caps.maxPrice ?? Infinity) - cart.payable,
  );
  if (remaining <= 0 || cart.delivery.etaMinutes > (caps.maxEtaMinutes ?? Infinity)) return;
  const rows: Choice[] = [];
  for (let page = 1; page <= 4; page++) {
    const result = await call("search_restaurants", {
      ...filters,
      page,
      limit: 5,
      dishLimit: 25,
      maxPrice: remaining,
      excludeAllergens: caps.allergens,
      diet: caps.diet,
      minSpiceLevel: caps.minSpiceLevel,
      maxSpiceLevel: caps.maxSpiceLevel,
      maxEtaMinutes: caps.maxEtaMinutes,
    });
    for (const r of result.restaurants) {
      if (cart.restaurant && r.id !== cart.restaurant.id) continue;
      for (const d of r.dishes) {
        if ((cart.items.find((i) => i.dishId === d.id)?.quantity ?? 0) + filters.quantity > 20) continue;
        rows.push({
          ...d,
          restaurant: r.name,
          restaurantId: r.id,
          quantity: filters.quantity,
          etaMinutes: Math.max(cart.delivery.etaMinutes, d.etaMinutes),
        });
      }
    }
    if (page >= result.pagination.totalPages) break;
  }
  return decide(
    rows,
    mood,
    skip,
    filters.sortBy === "fastestDelivery" ? 0 : 10,
    filters.sortBy === "lowestPrice",
  );
}
