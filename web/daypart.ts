import type { Kitchens } from "../src/dining.js";
import type { Cart } from "../src/chat/contracts.js";

export const periods = ["Breakfast", "Lunch", "Snack", "Dinner", "Late night"] as const;
export type Period = (typeof periods)[number];
export function mealAt(now: Date): Period {
  const h = new Date(now.getTime() + 330 * 60000).getUTCHours();
  return h < 5 || h >= 23
    ? "Late night"
    : h < 11
      ? "Breakfast"
      : h < 16
        ? "Lunch"
        : h < 19
          ? "Snack"
          : "Dinner";
}
const fits: Record<Period, RegExp> = {
  Breakfast: /dosa|idli|vada|upma|paratha|poha|fruit/i,
  Lunch: /rice|biryani|rajma|dal|paneer|bhature|khichdi/i,
  Snack: /chaat|samosa|puri|pav|roll|chikki|bhaji|fruit/i,
  Dinner: /biryani|curry|paneer|chicken|dal|noodles|manchurian/i,
  "Late night": /roll|noodles|dosa|khichdi|rice|idli/i,
};
export function eligibleDishes(menu: Kitchens, cart: Cart, portions: number, minutes = Infinity) {
  const f = cart.constraints;
  if (cart.delivery.etaMinutes > minutes || cart.exceeded) return [];
  return menu
    .filter((k) => k.open && (!cart.restaurant || k.id === cart.restaurant.id))
    .flatMap((k) =>
      k.dishes
        .filter(
          (d) =>
            d.price * portions <= cart.remaining &&
            d.eta <= Math.min(minutes, f.maxEtaMinutes ?? Infinity) &&
            d.spice >= (f.minSpiceLevel ?? 0) &&
            d.spice <= (f.maxSpiceLevel ?? 5) &&
            !d.allergens.some((a) => f.allergens?.includes(a)) &&
            (!f.diet ||
              f.diet === "nonveg" ||
              (f.diet === "eggetarian"
                ? d.diet !== "nonveg"
                : d.diet === "veg" && (f.diet !== "jain" || d.jain))) &&
            (cart.items.find((i) => i.dishId === d.id)?.quantity ?? 0) + portions <= 20,
        )
        .map((d) => ({
          ...d,
          venue: k.name, venueId:k.id, cuisine:k.cuisine,
          total: d.price * portions,
          eta: Math.max(d.eta, cart.delivery.etaMinutes),
        })),
    );
}

export function shortlist(menu: Kitchens, period: Period, cart: Cart, portions: number, minutes: number) {
  const rows=eligibleDishes(menu,cart,portions,minutes);
  const preferred = rows.filter((r) => fits[period].test(r.name));
  const pool = preferred.length ? preferred : rows;
  const seen = new Set<string>();
  return (["Quickest", "Lowest cost", "Top rated"] as const).flatMap((label) => {
    const score = (d: (typeof pool)[number]) =>
      label === "Quickest" ? d.eta : label === "Lowest cost" ? d.total : -d.rating;
    const name = (d: (typeof pool)[number]) => d.name.replace(/\s*\(.+\)$/, "");
    const pick = pool
      .filter((d) => !seen.has(name(d)))
      .sort(
        (a, b) =>
          score(a) - score(b) ||
          b.rating - a.rating ||
          a.total - b.total ||
          a.eta - b.eta ||
          a.id.localeCompare(b.id),
      )[0];
    if (!pick) return [];
    seen.add(name(pick));
    return [{ ...pick, label, preferred: !!preferred.length }];
  });
}
export function shares(total: number, count: number) {
  return Array.from({ length: count }, (_, i) => Math.floor(total / count) + Number(i < total % count));
}

// Read-only preview for a new delivery city. Carry all request restrictions over,
// but never count the previous city's items, distance or kitchen as local.
export function pickerOptions(menu: Kitchens, cart: Cart, portions: number) {
  const preview = !!cart.restaurant && cart.restaurant.city !== cart.delivery.city;
  const source = preview ? {
    ...cart, restaurant: null, items: [], subtotal: 0, payable: 0, remaining: cart.budget,
    exceeded: 0, delivery: { ...cart.delivery, etaMinutes: 0 },
  } : cart;
  return { preview, dishes: eligibleDishes(menu, source, portions) };
}
