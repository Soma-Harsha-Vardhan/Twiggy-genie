import { useState, useEffect } from "react";
import type { Cart } from "../src/chat/contracts.js";
import type { Kitchens } from "../src/dining.js";
import { api } from "./api.js";
import { eligibleDishes, mealAt } from "./daypart.js";

export type HistoryRow = {
  id: string;
  restaurant: { id: string; name: string; city: string };
  createdAt: string;
  payable: number;
  items: { name: string; dishId: string; quantity: number; lineTotal: number }[];
  status: string;
  delivery: { etaMinutes: number };
  timeline: { status: string; occurredAt: string }[];
};
type Dish = ReturnType<typeof eligibleDishes>[number];
const family = (name: string) =>
  name
    .toLowerCase()
    .replace(/\s*\([^()]+\)\s*$/, "")
    .trim();
export function freshPicks(rows: Dish[], orders: HistoryRow[], skip: string[]) {
  const avoid = new Set([...orders.flatMap((o) => o.items.map((i) => i.name)), ...skip].map(family));
  const eligible = rows.filter((d) => !avoid.has(family(d.name)));
  const selected: { d: Dish; why: string }[] = [];
  const used = new Set<string>();
  for (const why of ["Top rating", "Quickest", "Lowest price"]) {
    const score = (d: Dish) => (why === "Top rating" ? -d.rating : why === "Quickest" ? d.eta : d.total);
    const pool = eligible.filter((d) => !avoid.has(family(d.name)));
    const different = pool.filter((d) => !used.has(d.venueId));
    const best = (different.length ? different : pool).sort(
      (a, b) => score(a) - score(b) || a.eta - b.eta || b.rating - a.rating || a.price - b.price,
    )[0];
    if (!best) break;
    selected.push({ d: best, why });
    used.add(best.venueId);
    avoid.add(family(best.name));
  }
  return selected;
}
export function NextMeal({
  cart,
  added,
  old,
  exclude = [],
  close,
}: {
  cart: Cart | undefined;
  added: () => void;
  old?: HistoryRow;
  exclude?: string[];
  close: () => void;
}) {
  const [data, set] = useState<{ menu: Kitchens; orders: HistoryRow[] }>();
  const [busy, lock] = useState(false),
    [note, notify] = useState(""),
    [skip, omit] = useState<string[]>([]);
  const [retry, reload] = useState(0);
  useEffect(() => {
    let alive = true;
    set(undefined);
    notify("");
    void Promise.all([
      api<Kitchens>("dining/browse"),
      old ? Promise.resolve([] as HistoryRow[]) : api<HistoryRow[]>("orders"),
    ])
      .then(([menu, orders]) => {
        if (alive) set({ menu, orders });
      })
      .catch(() => {
        if (alive) notify("Couldn't check the current menu. Try refreshing.");
      });
    return () => {
      alive = false;
    };
  }, [old?.id, retry]);
  const picks =
    data && cart && !old
      ? freshPicks(eligibleDishes(data.menu, cart, 1), data.orders, [
          ...exclude,
          ...skip,
          ...cart.items.map((i) => i.name),
        ])
      : [];
  async function add(d: Dish, qty: number) {
    lock(true);
    notify("");
    try {
      await api("cart/items", { dishId: d.id, quantity: qty });
      added();
      close();
    } catch (e) {
      notify(e instanceof Error ? e.message : "Could not add this dish. Try refreshing.");
    } finally {
      lock(false);
    }
  }
  const card = (d: Dish, qty: number, label: string) => (
    <article key={d.id}>
      <span>{label}</span>
      <b>{d.name}</b>
      <small>
        {d.venue} · ★ {d.rating}
      </small>
      <small>
        {d.diet} · {d.eta} min · Spice {d.spice}/5
      </small>
      <small>Allergens · {d.allergens.join(", ").replaceAll("_", " ") || "None listed"}</small>
      <button type="button" disabled={busy} onClick={() => add(d, qty)}>
        + Add {qty} · ₹{d.total}
      </button>
    </article>
  );
  return (
    <section className="next-meal" aria-label="New meal options">
      <div className="row wrap">
        <h3>{old ? "Then & now" : "Something different"}</h3>
        <button onClick={close}>Close</button>
      </div>
      <p>
        {old
          ? "Current menu, profile and cart limits checked. Add each dish separately."
          : mealAt(new Date()) +
            " · Excludes the last 20 orders and your cart. Each pick prioritizes a different kitchen where possible."}
      </p>
      {data && cart ? (
        <div className="meal-deck">
          {old
            ? old.items.map((item) => {
                const dish = eligibleDishes(data.menu, cart, item.quantity).find(
                  (d) => d.id === item.dishId && d.venueId === old.restaurant.id && d.name === item.name,
                );
                if (!dish)
                  return (
                    <article key={item.dishId}>
                      <b>{item.name}</b>
                      <small>
                        Previously ₹{item.lineTotal}. Unavailable with the current menu, profile or cart limits.
                      </small>
                    </article>
                  );
                const delta = dish.total - item.lineTotal;
                return card(
                  dish,
                  item.quantity,
                  "Was ₹" +
                    item.lineTotal +
                    " · " +
                    (delta ? "₹" + Math.abs(delta) + (delta > 0 ? " more" : " less") : "Same price"),
                );
              })
            : picks.map(({ d, why }) => card(d, 1, why))}
        </div>
      ) : (
        !note && <p>Checking menus…</p>
      )}
      {!old && data && cart && !picks.length && <p>No more new dishes within these limits.</p>}
      <div className="row wrap">
        {!old && picks.length > 0 && (
          <button onClick={() => omit([...skip, ...picks.map(({ d }) => d.name)])}>Show different picks</button>
        )}
        {skip.length > 0 && <button onClick={() => omit([])}>Start over</button>}
        {note && (
          <>
            <span role="alert">{note}</span>
            <button onClick={() => reload(retry + 1)}>Refresh menu</button>
          </>
        )}
      </div>
    </section>
  );
}
