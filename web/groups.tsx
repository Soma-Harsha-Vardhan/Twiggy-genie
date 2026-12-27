import { Split } from "./extras.js";
import { useEffect, useRef, useState } from "react";
import { api, type User } from "./api.js";
import type { Group, Kitchens } from "../src/dining.js";

export function Groups({
  menu,
  user,
  imported,
  full,
}: {
  menu: Kitchens;
  user: User;
  imported: () => void;
  full: boolean;
}) {
  const kitchens = menu
    .filter((k) => k.open && k.dishes.length)
    .map((k) => ({ ...k, dishes: [...k.dishes].sort((a, b) => a.price - b.price) }));
  const [code, setCode] = useState(location.hash.slice(6));
  const [alias, setAlias] = useState(
    user.accountType === "evaluation" ? "Guest" : (user.name.split(" ")[0] ?? ""),
  );
  const [name, setName] = useState("Dinner club");
  const [kitchen, setKitchen] = useState(
    kitchens.find((k) => k.dishes[0]!.price * 2 <= user.profile.budget)?.id ?? kitchens[0]?.id ?? "",
  );
  const stored = "room-" + user.id;
  const [room, setRoom] = useState<Group>();
  const [dish, setDish] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [readError, setReadError] = useState("");
  const [copied, setCopied] = useState(false);
  const seq = useRef(0);
  const reading = useRef(false);
  const venue = kitchens.find((k) => k.id === room?.restaurantId);
  async function command(body: { kind: string; [key: string]: unknown }) {
    const n = ++seq.current;
    const read = body.kind === "read";
    if (!read) {
      setReadError("");
      setBusy(true);
      setError("");
    }
    try {
      const next = await api<Group | null>("dining/groups", body);
      if (n !== seq.current) return;
      if (location.hash.startsWith("#join=") && body.kind === "join")
        history.replaceState(null, "", location.pathname);
      if (next) sessionStorage.setItem(stored, next.code);
      else sessionStorage.removeItem(stored);
      if (!next) {
        close();
        return;
      }
      setReadError("");
      setDish((old) => (next.eligible.includes(old) ? old : ""));
      setRoom(next);
      if (body.kind === "transfer") imported();
    } catch (e) {
      if (n === seq.current) {
        const message = e instanceof Error ? e.message : "Could not update room.";
        if (read && /^Room closed|^Join the room first/.test(message)) close();
        if (read) setReadError(message);
        else setError(message);
      }
    } finally {
      if (n === seq.current) setBusy(false);
    }
  }
  useEffect(() => {
    const last = sessionStorage.getItem(stored);
    if (!code && last) void command({ kind: "read", code: last });
  }, []);
  useEffect(() => {
    if (!room || busy || ["DELIVERED", "CANCELLED", "CHANGED"].includes(room.outcome)) return;
    const t = setInterval(() => {
      if (!document.hidden && !reading.current) {
        reading.current = true;
        void command({ kind: "read", code: room.code }).finally(() => {
          reading.current = false;
        });
      }
    }, 5000);
    return () => clearInterval(t);
  }, [room?.code, room?.status, room?.outcome, busy]);
  const invite = location.origin + "/#join=" + room?.code;
  const close = () => {
    setBusy(false);
    setRoom(undefined);
    sessionStorage.removeItem(stored);
    setCode("");
    setError("");
    setDish("");
    setQuantity(1);
    setReadError("");
    setCopied(false);
    seq.current++;
  };
  return (
    <section className="page">
      <div className="eyebrow">One kitchen · Up to 12 people</div>
      <h1>
        Order <i>together</i>
      </h1>
      <p>
        Everyone chooses one dish and a quantity. Every pick must fit the whole group’s dietary restrictions.
        Only the host reviews and confirms checkout.
      </p>
      {(error || readError) && (
        <div role="alert">
          {readError || error} {room && <button onClick={close}>Back to groups</button>}
        </div>
      )}
      <fieldset disabled={busy}>
        {!room ? (
          <>
            <label>
              Your nickname
              <input value={alias} onChange={(e) => setAlias(e.target.value)} maxLength={24} />
            </label>
            <div className="duo">
              <form
                className="sheet"
                onSubmit={(e) => {
                  e.preventDefault();
                  void command({ kind: "create", restaurantId: kitchen, alias, title: name });
                }}
              >
                <h2>Host a table</h2>
                <label>
                  Group name
                  <input required value={name} onChange={(e) => setName(e.target.value)} maxLength={48} />
                </label>
                <label>
                  Restaurant in {user.profile.city}
                  <select required value={kitchen} onChange={(e) => setKitchen(e.target.value)}>
                    {kitchens.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.name} · from ₹{k.dishes[0]?.price}
                      </option>
                    ))}
                  </select>
                </label>
                <button className="primary" disabled={!alias.trim() || !kitchen}>
                  Create invite →
                </button>
              </form>
              <form
                className="sheet"
                onSubmit={(e) => {
                  e.preventDefault();
                  void command({ kind: "join", alias, code: code.trim().split("#join=").at(-1) });
                }}
              >
                <h2>Join friends</h2>
                <label>
                  Invite link or code
                  <input
                    required
                    placeholder="Paste your invite"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                  />
                </label>
                <p>
                  Share only with your group. Nicknames, dish choices and the group budget are visible to
                  members.
                </p>
                <button className="primary" disabled={!alias.trim() || !code.trim()}>
                  Join group →
                </button>
              </form>
            </div>
            <small>Rooms last one hour or until the server restarts. Your personal cart stays separate.</small>
          </>
        ) : (
          <>
            <div className="sheet">
              <div className="row wrap">
                <h2>{room.title}</h2>
                <b>{room.restaurant}</b>
              </div>
              {room.status === "sent" ? (
                <p role="status" className="group-outcome">
                  {room.outcome === "REVIEW"
                    ? "In the host’s cart · Waiting for checkout. No order placed yet."
                    : room.outcome === "CHANGED"
                      ? "The host changed the shared cart. Tracking stopped for this selection."
                      : "Group order · " + room.outcome.replaceAll("_", " ")}
                </p>
              ) : (
                <>
                  <div className="row wrap">
                    <code>{room.code}</code>
                    <button
                      className="quiet"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(invite);
                          setCopied(true);
                        } catch {
                          setError("Copy the displayed code instead.");
                        }
                      }}
                    >
                      {copied ? "Link copied" : "Copy invite link"}
                    </button>
                  </div>
                  <small>
                    Live updates every 5 seconds · Closes {new Date(room.expires).toLocaleTimeString()}
                  </small>
                </>
              )}
              {room.members.map((m, i) => (
                <div key={i} className="row strip wrap">
                  <b>
                    {m.alias}
                    {m.me ? " (you)" : ""}
                    {m.host ? " · Host" : ""}
                  </b>
                  <span>
                    {m.item
                      ? m.item.quantity + " × " + m.item.name + " · ₹" + m.item.price * m.item.quantity
                      : "Choosing…"}
                  </span>
                </div>
              ))}
              {room.total > room.limit && (
                <p role="alert">Over budget by ₹{room.total - room.limit}. Reduce or remove a pick.</p>
              )}
              <strong>
                ₹{room.total} of ₹{room.limit}
              </strong>
            </div>
            {room.total > 0 && <Split total={room.total} people={room.members.length} group/>}
            {room.status === "open" && (
              <div className="sheet">
                <small>
                  Only dishes that fit everyone’s dietary preferences are shown. Budget changes sync within five
                  seconds.
                </small>
                {!venue?.dishes.some((d) => room.eligible.includes(d.id)) && (
                  <p>No compatible dishes. Check everyone’s city and preferences.</p>
                )}
                <h2>Your pick</h2>
                <label>
                  Dish
                  <select aria-label="Dish" value={dish} onChange={(e) => setDish(e.target.value)}>
                    <option value="">Choose a dish</option>
                    {venue?.dishes
                      .filter((d) => room.eligible.includes(d.id))
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} · ₹{d.price} · {d.id} · {d.allergens.join(", ") || "No listed allergens"}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  Portions
                  <input
                    type="number"
                    min="1"
                    max="10"
                    value={quantity}
                    onChange={(e) => setQuantity(+e.target.value)}
                  />
                </label>
                <div className="row wrap">
                  <button
                    className="quiet"
                    onClick={() => command({ kind: "pick", dishId: null, quantity: 1, code: room.code })}
                  >
                    Remove pick
                  </button>
                  <button
                    className="primary"
                    disabled={!dish || !room.eligible.includes(dish)}
                    onClick={() => command({ kind: "pick", dishId: dish, quantity, code: room.code })}
                  >
                    Save my pick
                  </button>
                </div>
                {room.host && (
                  <>
                    {full && <p>Finish or clear your existing cart first.</p>}
                    <button
                      className="primary"
                      disabled={full || room.total > room.limit || room.members.some((m) => !m.item)}
                      onClick={() => command({ kind: "transfer", code: room.code, version: room.version })}
                    >
                      Move ₹{room.total} to my cart →
                    </button>
                  </>
                )}
              </div>
            )}
            <button
              onClick={() => (room.status === "sent" ? close() : command({ kind: "leave", code: room.code }))}
            >
              {room.status === "sent" ? "Start another group" : room.host ? "Close group" : "Leave group"}
            </button>
          </>
        )}
      </fieldset>
    </section>
  );
}
