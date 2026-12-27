import { useEffect, useState } from "react";
import type { Kitchens } from "../src/dining.js";
import { api, type User } from "./api.js";
import { Icon } from "./icons.js";
import { Groups } from "./groups.js";

type Props = { user: User; imported: (bill?: import("./bill.js").Bill) => void; full: boolean };
type Meal = Kitchens[number]["dishes"][number];
function Browse({ menu, user, imported }: { menu: Kitchens; user: User; imported: () => void }) {
  const [q, setQ] = useState("");
  const [cuisine, setCuisine] = useState("");
  const [max, setMax] = useState("");
  const [time, setTime] = useState("");
  const [hot, setHot] = useState(false);
  const [focus, setFocus] = useState("");
  const [status, setStatus] = useState("");
  const [adding, setAdding] = useState(false);
  const term = q.toLowerCase().trim();
  const matches = menu
    .filter((k) => !cuisine || k.cuisine === cuisine)
    .map((k) => ({
      ...k,
      dishes: k.dishes.filter(
        (d) =>
          (!term || (k.name + " " + d.name + " " + k.cuisine).toLowerCase().includes(term)) &&
          (!max || d.price <= +max) &&
          (!time || d.eta <= +time) &&
          (!hot || d.spice >= 4),
      ),
    }))
    .filter((k) => k.dishes.length || (!hot && !max && !time && k.name.toLowerCase().includes(term)));
  const active = matches.find((k) => k.id === focus);
  async function add(d: Meal) {
    setAdding(true);
    setStatus("");
    try {
      await api("cart/items", {
        dishId: d.id,
        quantity: 1,
        constraints: {
          ...(time && { maxEtaMinutes: +time }),
          ...(max && { maxPrice: +max }),
          ...(hot && { minSpiceLevel: 4 }),
        },
      });
      imported();
      setStatus(d.name + " added · ₹" + d.price);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Could not add dish.");
    } finally {
      setAdding(false);
    }
  }
  return (
    <section className="page">
      {active ? (
        <>
          <button
            onClick={() => {
              setFocus("");
              setStatus("");
            }}
          >
            ← All restaurants
          </button>
          <h1>{active.name}</h1>
          <p>
            {active.cuisine} · ★ {active.rating} · {active.open ? "Open" : "Closed"} · {active.dishes.length}{" "}
            matching dishes
          </p>
          <small>
            Based on listed allergens. Cross-contact is unknown. Price, time and spice filters also apply to your
            cart.
          </small>
          {status && (
            <div role="status" className="notice">
              {status}
            </div>
          )}
          {!active.dishes.length && <p className="sheet">No dishes here match your profile and filters.</p>}
          {active.dishes.map((d) => (
            <div key={d.id} className="sheet row wrap">
              <div>
                <h3>{d.name}</h3>
                <p>
                  ★ {d.rating} · {d.eta} min · {d.diet} · Spice {d.spice}/5
                </p>
                <small>Listed allergens · {d.allergens.join(", ") || "None listed"}</small>
              </div>
              <button className="quiet" disabled={!active.open || adding} onClick={() => add(d)}>
                {active.open ? "+ Add" : "Closed"} ₹{d.price}
              </button>
            </div>
          ))}
        </>
      ) : (
        <>
          <div className="eyebrow">
            {matches.length} restaurants · {matches.filter((k) => k.open).length} open
          </div>
          <h1>
            Explore <i>{user.profile.city}</i>
          </h1>
          <p>All kitchens in your city. Dishes are filtered by your profile and budget.</p>
          <div className="filters">
            <label>
              <Icon name="Search" />
              <input
                aria-label="Search restaurants or dishes"
                type="search"
                placeholder="Dish or restaurant"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </label>
            <select aria-label="Cuisine" value={cuisine} onChange={(e) => setCuisine(e.target.value)}>
              <option value="">All cuisines</option>
              {[...new Set(menu.map((k) => k.cuisine))].sort().map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              aria-label="Budget"
              placeholder="Max ₹"
              value={max}
              onChange={(e) => setMax(e.target.value)}
            />
            <input
              type="number"
              min={1}
              aria-label="Delivery time"
              placeholder="Max min"
              value={time}
              onChange={(e) => setTime(e.target.value)}
            />
            <button className="quiet" aria-pressed={hot} onClick={() => setHot(!hot)}>
              Spicy {hot ? "✓" : ""}
            </button>
          </div>
          {matches.length === 0 && (
            <p className="sheet">
              No matches.{" "}
              <button
                onClick={() => {
                  setQ("");
                  setCuisine("");
                  setTime("");
                  setMax("");
                  setHot(false);
                }}
              >
                Reset filters
              </button>
            </p>
          )}
          <div className="kitchens">
            {matches.map((k) => (
              <button
                key={k.id}
                className="kitchen"
                onClick={(e) => {
                  setFocus(k.id);
                  e.currentTarget.closest(".page")?.scrollTo(0, 0);
                }}
              >
                <div className="row">
                  <span className="eyebrow">{k.cuisine}</span>
                  <span className="stars">★ {k.rating}</span>
                </div>
                <h3>{k.name}</h3>
                <p>
                  {k.dishes
                    .slice(0, 2)
                    .map((d) => d.name)
                    .join(" · ") || "No matching dishes"}
                </p>
                <div className="row">
                  <span>{k.open ? (k.dishes[0] ? k.dishes[0].eta + " min +" : "Open") : "Closed"}</span>
                  {!!k.dishes.length && <span>From ₹{Math.min(...k.dishes.map((d) => d.price))}</span>}
                  <b>{k.dishes.length} →</b>
                </div>
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
export function Dining(props: Props & { groups: boolean }) {
  const [menu, setMenu] = useState<Kitchens>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    setError(false);
    api<Kitchens>("dining/browse")
      .then((data) => {
        if (alive) setMenu(data);
      })
      .catch(() => {
        if (alive) setError(true);
      });
    return () => {
      alive = false;
    };
  }, [attempt]);
  if (!menu)
    return (
      <section className="page">
        {error ? (
          <button onClick={() => setAttempt(attempt + 1)}>Menu unavailable · Retry</button>
        ) : (
          "Loading your city’s menu…"
        )}
      </section>
    );
  return props.groups ? <Groups {...props} menu={menu} /> : <Browse {...props} menu={menu} />;
}
