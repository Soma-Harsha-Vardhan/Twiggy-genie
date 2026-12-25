import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Action, Cart, Event, Order, Review } from "../src/chat/contracts.js";
import { api, stream, type User } from "./api.js";
import { Account, Logo } from "./account.js";
import { Basket, Quote } from "./cards.js";
import { Results } from "./results.js";
import { Activity, Budget, type Trace } from "./activity.js";
import { Tracking } from "./tracking.js";
import { latestOrder } from "./timeline.js";
import "./style.css";

type Message = Extract<Event, { type: "choices" | "menu" | "reply" }> | { type: "user"; text: string };
const changes = new BroadcastChannel("twiggy-updates");
const examples = ["Spicy under ₹300 in 30 minutes, no peanuts", "Chinese food, no soy", "Mujhe dosa chahiye"];

function Chat({ user, refresh, onUser }: { user: User; refresh: () => Promise<boolean>; onUser: (user: User | null) => void }) {
  // This tab identifier is public. Only the matching authenticated session can resume it.
  const [conversation] = useState(() => {
    const id = sessionStorage.getItem("thread") ?? crypto.randomUUID();
    sessionStorage.setItem("thread", id);
    return id;
  });
  const [messages, setMessages] = useState<Message[]>([]);
  const [cart, setCart] = useState<Cart>();
  const [review, setReview] = useState<Review | null>(null);
  const [order, setOrder] = useState<Order>();
  const [trace, setTrace] = useState<Trace[]>([]);
  const [paused, setPaused] = useState(false);
  const clockOffset = useRef(0);
  const [activeList, setActiveList] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [mobile, setMobile] = useState(false);
  const profile = useRef<HTMLDialogElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const active = useRef<AbortController | null>(null);
  const append = (m: Message) => setMessages(old => [...old.slice(-29), m]);
  function receive(event: Event) {
    switch (event.type) {
      case "tool": {
        setTrace(t => [...t.filter(row => !(event.phase === "finish" && row.phase === "start" && row.name === event.name)).slice(-15), event]);
        break;
      }
      case "cart": setCart(event.cart); break;
      case "review": setReview(event.review); break;
      case "order":
        if (event.observedAt) clockOffset.current = event.observedAt - Date.now();
        setOrder(old => latestOrder(old, event.order));
        setPaused(false);
        break;
      case "choices": setActiveList(event.revision); append(event); break;
      case "reply":
        if (["NO_MATCH", "DECLINED", "PLACED"].includes(event.code)) setActiveList("");
        append(event);
        break;
      case "menu": append(event); break;
    }
  }

  async function send(action: Action) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError("");
    if (action.kind !== "sync") { setReview(null); setMobile(false); }
    if (action.kind === "message") {
      const sensitive = /bearer|password|confirmationId|[A-Za-z0-9_-]{43}/i.test(action.text)
        || (user.profile.address && action.text.includes(user.profile.address));
      append({ type: "user", text: sensitive ? "Private message hidden" : action.text });
      setDraft("");
    }
    try {
      await stream(conversation, action, controller.signal, event => {
        receive(event);
        if (event.type === "reply" && ["UPDATED", "PLACED"].includes(event.code)) changes.postMessage("cart");
      });
    } catch {
      setReview(null);
      setError("Connection interrupted. Check your cart and orders before retrying.");
      await refresh();
    } finally {
      active.current = null;
      setBusy(false);
    }
  }

  useEffect(() => {
    const sync = async () => { if (await refresh()) void send({ kind: "sync" }); };
    void send({ kind: "sync" });
    window.addEventListener("focus", sync);
    changes.onmessage = sync;
    return () => { window.removeEventListener("focus", sync); changes.onmessage = null; active.current?.abort(); };
  }, []);
  useEffect(() => {
    const last = messages.at(-1);
    const feed = end.current?.closest(".feed");
    if (!feed) return;
    const target = review ? feed.querySelector(".quote") : last?.type === "choices"
      ? Array.from(feed.querySelectorAll(".options")).at(-1)?.previousElementSibling
      : last?.type === "reply" && last.code === "PLACED" ? feed.querySelector(".tracking") : null;
    if (target) target.scrollIntoView({ block: "start" });
    else if (last && order) Array.from(feed.querySelectorAll(".bubble")).at(-1)?.scrollIntoView({ block: "nearest" });
    else end.current?.scrollIntoView({ block: "end" });
  }, [messages, review, order?.orderId]);
  useEffect(() => {
    if (!review) return;
    const timer = setTimeout(() => { setReview(null); setError("Review expired. Request a fresh one."); },
      Math.max(0, Date.parse(review.expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [review]);

  const id = order?.orderId;
  const terminal = order?.status === "CANCELLED" || order?.status === "DELIVERED";
  useEffect(() => {
    if (!id || terminal || paused) return;
    const controller = new AbortController();
    async function follow(orderId: string) {
      while (!controller.signal.aborted) {
        let failed = false;
        await stream(conversation, { kind: "watch", orderId }, controller.signal, e => {
          if (e.type === "reply") failed = true;
          if (!controller.signal.aborted) receive(e);
        });
        if (failed) { setPaused(true); break; }
      }
    }
    void follow(id).catch(() => { if (!controller.signal.aborted) setPaused(true); });
    return () => controller.abort();
  }, [id, terminal, paused]);

  const count = cart?.items.reduce((n, i) => n + i.quantity, 0) ?? 0;
  return <main className="workspace">
    <header><Logo/><div className="actions">
      <small className="badge">Simulation</small>
      <button className="location" onClick={() => profile.current?.showModal()}>{user.profile.city} ⌄</button>
      <button className="avatar" title="Profile and sign out" aria-label="Edit profile" onClick={() => profile.current?.showModal()}>{user.name[0]?.toUpperCase()}</button>
        <button className="mobile" aria-controls="basket" aria-expanded={mobile} onClick={() => setMobile(!mobile)}>Cart ({count})</button>
    </div></header>
    <div className="layout">
      <section className="chat">
        <div className="feed" aria-live="polite">
          <div className="greeting"><span className="spark">✦</span>
            <h1>What's cooking, <i>{user.name.split(" ")[0]}?</i></h1>
            <p>Tell me what you’re craving. I’ll check your diet, budget and delivery time.</p>
            <div className="chips">{examples.map(text => <button key={text} disabled={busy} onClick={() => send({ kind: "message", text })}>{text}</button>)}</div>
          </div>
          <fieldset disabled={busy}>
            {messages.map((m, i) => {
              if (m.type === "choices") return <Results key={m.revision} {...m} active={activeList === m.revision} send={send}/>;
              if (m.type === "menu") return <details key={i} open><summary>{m.menu.restaurant.name}</summary>
                {m.menu.dishes.map(d => <p key={d.id}>{d.name} · ₹{d.price} · {d.dietaryEligible && d.withinBudget ? "Fits profile" : "Restricted"}</p>)}</details>;
              return <div className={"bubble " + m.type} key={i}>{m.text}
                {m.type === "reply" && m.alternatives && i === messages.length - 1 &&
                  <div className="chips"><button onClick={() => send({ kind: "message", text: "Show alternatives" })}>
                    Try other dishes and restaurants with the same limits</button></div>}
                {m.type === "reply" && m.code === "BUDGET_EXCEEDED" && i === messages.length - 1 &&
                  <div className="chips"><button onClick={() => send({ kind: "decline" })}>Keep cart</button>
                    <button onClick={() => send({ kind: "message", text: "something cheaper" })}>Find cheaper</button></div>}
              </div>;
            })}
            {review && <Quote view={review} send={send}/>}
            {order && <Tracking key={order.orderId} order={order} send={send} paused={paused} offset={clockOffset.current}/>}
          </fieldset>
          <div ref={end}/>
        </div>
        <div className="dock">
          {error && <p role="alert">{error}</p>}
          <Activity trace={trace} busy={busy}/>
          <form className="compose" onSubmit={e => { e.preventDefault(); if (draft.trim()) void send({ kind: "message", text: draft.trim() }); }}>
            <input aria-label="Message Genie" value={draft} onChange={e => setDraft(e.target.value)} maxLength={400} placeholder="Ask Genie for a dish or a swap…"/>
            {busy ? <button type="button" className="primary" onClick={() => active.current?.abort()}>Stop</button> :
              <button className="primary" disabled={!draft.trim()} aria-label="Send message">↑</button>}
          </form>
          <small>English & Hinglish · Simulated orders only</small>
        </div>
      </section>
      <aside id="basket" aria-label="Shopping cart" className={mobile ? "open" : ""} onKeyDown={e => {
        if (e.key === "Escape" && mobile) {
          setMobile(false);
          document.querySelector<HTMLButtonElement>('[aria-controls="basket"]')?.focus();
        }
      }}>
        <div className="row"><h2>Your cart <span>{count}</span></h2><button className="mobile" onClick={() => setMobile(false)}>Close</button></div>
        <p className="restrictions">{user.profile.diet} · {user.profile.allergens.length ? "No " + user.profile.allergens.join(", ") : "No exclusions"}</p>
        <fieldset disabled={busy}><Basket cart={cart} send={send}/></fieldset>
        <div className="balance">
          <Budget cart={cart} saved={user.profile.budget}/>
          <button className="primary" disabled={busy || !cart?.safety.allowed} onClick={() => send({ kind: "review" })}>Review order →</button>
          <button disabled={busy} onClick={() => send({ kind: "sync" })}>Refresh cart</button>
        </div>
      </aside>
    </div>
    <dialog ref={profile}>
      <div className="row"><button onClick={async () => {
        try { await api("auth/logout", {}); onUser(null); }
        catch { setError("Sign out failed. Please retry."); profile.current?.close(); }
      }}>Sign out</button><button onClick={() => profile.current?.close()}>Close</button></div>
      <Account user={user} onUser={updated => { profile.current?.close(); onUser(updated); }}/>
    </dialog>
  </main>;
}

function App() {
  const [user, setUser] = useState<User | null>();
  function update(next: User | null) {
    if (!next) sessionStorage.removeItem("thread");
    setUser(next);
    changes.postMessage("account");
  }
  async function refresh() {
    try {
      const next = await api<User>("auth/me");
      setUser(next);
      return user?.id === next.id;
    } catch { setUser(null); return false; }
  }
  useEffect(() => { void refresh(); }, []);
  if (user === undefined) return <p role="status">Opening Twiggy Genie…</p>;
  return user ? <Chat key={JSON.stringify([user.id, user.name, user.profile])} user={user} onUser={update} refresh={refresh}/> :
    <Account onUser={update}/>;
}

createRoot(document.getElementById("root")!).render(<App/>);
