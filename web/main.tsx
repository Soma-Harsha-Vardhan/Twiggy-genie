import {Pick} from "./pick.js";
import { BillEditor, validBill, type Bill } from "./bill.js";
import { MealBoard, Voice } from "./extras.js";
import { DecisionPanel, SavingsPanel } from "./decisions.js";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Action, Cart, Event, Order, Review } from "../src/chat/contracts.js";
import { isTrial, api, stream, type User } from "./api.js";
import { Account, Logo } from "./account.js";
import { Basket, Quote } from "./cards.js";
import { Results } from "./results.js";
import { Activity, Budget, type Planning, type Trace } from "./activity.js";
import { cartUpdates } from "./cart-sync.js";
import { Tracking } from "./tracking.js";
import { latestOrder } from "./timeline.js";
import { Dining } from "./dining.js";
import { Evals, Lab } from "./evals.js";
import {NextMeal} from "./nextmeal.js";
import { Orders, Rescue } from "./orders.js";
import { Icon, pages, type Page } from "./icons.js";
import { Plate } from "./plate.js";
import "./style.css";
import "./studio.css";
import "./phase10.css";

type Message = Extract<Event, { type: "choices" | "menu" | "reply" }> | { type: "user"; text: string };
const examples: [string, string][] = [
  ["In a hurry", "Spicy under ₹300 in 30 minutes, no peanuts"],
  ["Best value", "I’m craving an affordable dosa under ₹300"],
  ["Try Hinglish", "Mujhe kuch teekha aur sasta khana chahiye"],
  ["Food guide", "What’s the difference between pulao and biryani?"]
];

function Chat({ user, refresh, onUser }: { user: User; refresh: () => Promise<boolean>; onUser: (user: User | null) => void }) {
  // This tab identifier is public. Only the matching authenticated session can resume it.
  const [conversation] = useState(() => {
    const id = sessionStorage.getItem("thread") ?? crypto.randomUUID();
    sessionStorage.setItem("thread", id);
    return id;
  });
  const [page,setPage]=useState<Page>(location.hash.startsWith("#join=")?"Groups":"Genie");
  const [mode,setMode]=useState<"limited"|"question"|"local">("limited");
  const [allocation, allocate]=useState<Bill>();
  function imported(bill?:Bill){
    showNew(false);
    setPanel("closed");
    if(bill)allocate(bill);
    setReview(null);setActiveList("");
    if(page==="Groups"){setPage("Genie");setMobile(window.innerWidth<=800)}
    void send({kind:"sync",cartOnly:true}, true);
  }
  const [messages, setMessages] = useState<Message[]>([]);
  const [cart, setCart] = useState<Cart>();
  const split=cart&&validBill(allocation,cart.cartVersion,cart.payable);
  const [review, setReview] = useState<Review | null>(null);
  const [panel,setPanel] = useState<"full"|"closed">("closed");
  const [skipFoods,skip]=useState<string[]>([]);
  const [discover,showNew]=useState(false);
  const [order, setOrder] = useState<Order>();
  const [trace, setTrace] = useState<Trace[]>([]);
  const [planning,setPlanning] = useState<Planning>();
  const [background, setBackground] = useState(0);
  const [visible, setVisible] = useState(!document.hidden);
  const version = useRef(-1);
  const updates = useRef<ReturnType<typeof cartUpdates> | null>(null);
  const [external, setExternal] = useState(false);
  const [paused, setPaused] = useState(false);
  const clockOffset = useRef(0);
  const [activeList, setActiveList] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const editor = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const field = editor.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = field.scrollHeight + "px";
  }, [draft, page]);
  function sendDraft() {
    if (!busy && draft.trim()) void send({ kind: "message", text: draft.trim() });
  }
  const [error, setError] = useState("");
  const [mobile, setMobile] = useState(false);
  const profile = useRef<HTMLDialogElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const active = useRef<AbortController | null>(null);
  const append = (m: Message) => setMessages(old => [...old.slice(-29), m]);
  function receive(event: Event, automatic = false) {
    switch (event.type) {
      case "start": setExternal(event.provider === "router"); break;
      case "planning":
        setPlanning(event.receipt);
        break;
      case "tool": {
        if (automatic) {
          if (event.phase === "start") setBackground(n => n + 1);
          break;
        }
        setTrace(t => [...t.filter(row => !(event.phase === "finish" && row.phase === "start" && row.name === event.name)).slice(-15), event]);
        break;
      }
      case "cart":
        version.current = event.cart.cartVersion;
        setCart(event.cart);
        break;
      case "done": if (event.clearChoices) setActiveList(""); break;
      case "review": setReview(event.review); break;
      case "order":
        if (event.observedAt) clockOffset.current = event.observedAt - Date.now();
        setOrder(old => latestOrder(old, event.order));
        setPaused(false);
        break;
      case "choices": if(event.skipped)skip(event.skipped); setActiveList(event.revision); append(event); break;
      case "reply":
        if (["NO_MATCH", "DECLINED", "PLACED"].includes(event.code)) setActiveList("");
        append(event);
        break;
      case "menu": append(event); break;
    }
  }

  async function send(action: Action, automatic = false) {
    if (active.current) return;
    if(action.kind==="message"&&/^(?:(?:show|see|view|open|where are|list)(?: me)? )?(?:my )?(?:previous orders?|past orders?|last orders?|order history|orders)[?!. ]*$/i.test(action.text.trim())){
      setPage("Orders");setMobile(false);setDraft("");return;
    }
    if(action.kind!=="sync"){
      showNew(false);
      setPanel("closed");
    }
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError("");
    if (action.kind !== "sync") { setPlanning(undefined);setTrace([]);setPage("Genie"); setReview(null); setMobile(false); }
    if (action.kind === "message") {
      action={...action,mode};
      const sensitive = /bearer|password|confirmationId|[A-Za-z0-9_-]{43}/i.test(action.text)
        || (user.profile.address && action.text.includes(user.profile.address));
      append({ type: "user", text: sensitive ? "Private message hidden" : action.text });
      setDraft("");
    }
    try {
      await stream(conversation, action, controller.signal, event => {
        if (controller.signal.aborted) return;
        if (!automatic && event.type === "order" && (action.kind !== "message"
          || !["DELIVERED","CANCELLED"].includes(event.order.status)
          || /^(track|cancel|where is my order|order status)/i.test(action.text.trim()))) setPanel("full");
        receive(event, automatic);
      });
    } catch {
      if (controller.signal.aborted && automatic) return;
      if (action.kind !== "sync") setActiveList("");
      setReview(null);
      setError("Connection interrupted. Check your cart and orders before retrying.");
      if (!controller.signal.aborted) await refresh();
    } finally {
      active.current = null;
      setBusy(false);
      updates.current?.flush();
    }
  }

  useEffect(() => {
    const visibility = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      active.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (!visible) return;
    if(isTrial()){
      void send({kind:"sync",cartOnly:version.current>=0},true);
      return;
    }
    const subscription = cartUpdates(() => new EventSource("/api/cart/events"),
      () => version.current, () => Boolean(active.current),
      () => void send({ kind: "sync", cartOnly: version.current >= 0 }, true));
    updates.current = subscription;
    return () => { subscription.close(); updates.current = null; };
  }, [visible]);
  useEffect(() => {
    const last = messages.at(-1);
    const feed = end.current?.closest(".feed");
    if (!feed || page!=="Genie") return;
    if(!messages.length&&!order&&!review){feed.scrollTop=0;return}
    if(discover){feed.querySelector(".next-meal")?.scrollIntoView({block:"start"});return}
    if(order&&!review&&panel==="full"){const card=feed.querySelector(".tracking, .finished");if(card){card.scrollIntoView({block:"start"});return}}
    const target = review ? feed.querySelector(".quote") : last?.type === "choices"
      ? Array.from(feed.querySelectorAll(".options")).at(-1)?.previousElementSibling
      : last?.type === "reply" && last.code === "PLACED" ? feed.querySelector(".tracking") : null;
    if (review && target) target.scrollIntoView({ block:"start" });
    else if (last?.type === "reply" && (last.offer || last.decision)) {
      Array.from(feed.querySelectorAll(".bubble")).at(-1)?.scrollIntoView({ block: "start" });
    } else if (target) target.scrollIntoView({ block: "start" });
    else if (last && order) Array.from(feed.querySelectorAll(".bubble")).at(-1)?.scrollIntoView({ block: "nearest" });
    else end.current?.scrollIntoView({ block: "end" });
  }, [messages, review, order?.orderId,order?.status==="DELIVERED",page,discover,panel]);
  useEffect(() => {
    if (!review) return;
    const timer = setTimeout(() => { setReview(null); setError("Review expired. Request a fresh one."); },
      Math.max(0, Date.parse(review.expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [review]);

  const id = order?.orderId;
  const terminal = order?.status === "CANCELLED" || order?.status === "DELIVERED";
  useEffect(() => {
    if (!visible || !id || terminal || paused) return;
    const controller = new AbortController();
    async function follow(orderId: string) {
      while (!controller.signal.aborted) {
        let failed = false;
        let ended = false;
        await stream(conversation, { kind: "watch", orderId }, controller.signal, e => {
          if (e.type === "reply") failed = true;
          if (e.type === "order") ended = ["DELIVERED", "CANCELLED"].includes(e.order.status);
          if (!controller.signal.aborted) receive(e, true);
        });
        if (controller.signal.aborted || ended) break;
        if (failed) { setPaused(true); break; }
      }
    }
    void follow(id).catch(() => { if (!controller.signal.aborted) setPaused(true); });
    return () => controller.abort();
  }, [id, terminal, paused, visible]);

  const showOrders=()=>{setPage("Orders");setMobile(false)};
  const explore=()=>{setReview(null);setPanel("closed");showNew(true);setMobile(false);setPage("Genie")};
  const count = cart?.items.reduce((n, i) => n + i.quantity, 0) ?? 0;
  return <main className="workspace">
    <header><Logo/><nav aria-label="Main">{pages.map(item=><button key={item} aria-label={item} aria-current={page===item?"page":undefined} onClick={()=>{setPage(item);setMobile(false)}}><Icon name={item}/><span>{item==="Rescue Simulator"?<>Rescue<span className="rescue-suffix"> Simulator</span></>:item}</span></button>)}</nav><div className="actions">

      <button className="location" onClick={() => profile.current?.showModal()}><Icon name="Pin"/>{user.profile.city} ⌄</button>
      <button className="avatar" title="Profile and sign out" aria-label="Edit profile" onClick={() => profile.current?.showModal()}>{user.accountType==="evaluation"?"G":user.name[0]?.toUpperCase()}</button>
        <button className="mobile" aria-controls="basket" aria-expanded={mobile} onClick={() => setMobile(!mobile)}>Cart ({count})</button>
    </div></header>
    <div className={"layout"+((page==="Evals"||page==="AI Safety Lab")?" report":"")}>
      {page==="AI Safety Lab"&&<section className="page evals"><Lab/></section>}
      {page==="Evals"&&<Evals/>}
      {page==="Pick for me"&&<Pick skip={skipFoods} setSkip={skip} cart={cart} imported={imported} busy={busy}/>}
      {page==="Rescue Simulator"&&<section className="page" aria-label="Rescue Simulator">
        <h1>Rescue <i>simulator</i></h1>
        <Rescue/>
      </section>}
      {page==="Orders"&&<Orders user={user} cart={cart} added={imported} explore={explore} track={orderId=>{setOrder(undefined);void send({kind:"track",orderId})}}/>}
      {(page==="Browse"||page==="Groups")&&<Dining groups={page==="Groups"} user={user} full={count>0} imported={imported}/>}
      <section className="chat" hidden={page!=="Genie"}>
        <div className="feed" aria-live="polite">
          {!discover&&!messages.length&&(!order||panel==="closed")&&!review&&<div className="greeting">
            <div className="hero"><div><div className="eyebrow">Your table in {user.profile.city}</div>
            <h1>What's cooking{user.accountType==="evaluation"?"":","}<br/><i>{user.accountType==="evaluation"?"today":user.name.split(" ")[0]}?</i></h1>
            <p>Tell me what you’re craving. I’ll check the menu, price and delivery time.</p></div>
            <Plate/></div>
            <MealBoard cart={cart} imported={imported}/>
            <div className="row"><h3>Start with a craving</h3><button onClick={()=>setPage("Browse")}>Browse menus →</button></div>
            <div className="prompts">{examples.map(([title,text]) => <button key={title} disabled={busy} onClick={() => send({ kind: "message", text })}><b>{title} ↗</b>{text}</button>)}</div>
          </div>}
          <fieldset disabled={busy}>
            {messages.map((m, i) => {
              if (m.type === "choices") return <div key={m.revision}><Results {...m} active={activeList === m.revision} send={send}/>
                {m.revision===activeList&&!m.swap&&m.info&&<div className="priority" role="group" aria-label="Rank these matches">
                  <span>Keep my limits</span>
                  {([["highestRating","Top rated"],["fastestDelivery","Fastest"],["lowestPrice","Lowest price"]] as const).map(([sort,label])=>
                  <button key={sort} disabled={m.info?.sort===sort} aria-pressed={m.info?.sort===sort} onClick={()=>send({kind:"rerank",revision:m.revision,sort})}>{label}</button>)}
                </div>}
                {m.revision===activeList&&<div className="chips"><button onClick={()=>send({kind:"message",text:"What is this dish?"})}>Explain this dish</button>
                  {m.items.length>1&&<button onClick={()=>send({kind:"message",text:"Compare these"})}>Compare options</button>}</div>}</div>;
              if (m.type === "menu") return <details key={i} open><summary>{m.menu.restaurant.name}</summary>
                {m.menu.dishes.map(d => <p key={d.id}>{d.name} · ₹{d.price} · {d.dietaryEligible && d.withinBudget ? "Fits profile" : "Restricted"}</p>)}</details>;
              return <div className={"bubble " + m.type} key={i}>{m.text}
                {m.type === "reply" && m.decision && <DecisionPanel data={m.decision} send={send}
                  active={i === messages.length - 1 || (i === messages.length - 2 && messages.at(-1)?.type === "choices")}/>}
                {m.type === "reply" && m.offer && <SavingsPanel data={m.offer} send={send}
                  active={i === messages.length - 1 && cart?.cartVersion === m.offer.version}/>}

                {m.type === "reply" && m.alternatives && i === messages.length - 1 &&
                  <div className="chips"><button onClick={() => send({ kind: "message", text: "Show alternatives" })}>
                    Try other dishes and restaurants with the same limits</button></div>}
                {m.type === "reply" && m.code === "BUDGET_EXCEEDED" && !m.offer && i === messages.length - 1 &&
                  <div className="chips"><button onClick={() => send({ kind: "decline" })}>Keep cart</button>
                    <button onClick={() => send({ kind: "message", text: "something cheaper" })}>Find cheaper</button></div>}
              </div>;
            })}
            {review && <Quote view={review} send={send} bill={validBill(split,review.cart.cartVersion,review.cart.payable)}/>}
            {order&&panel==="full"&&!terminal&&<Tracking key={order.orderId} order={order} send={send} paused={paused} offset={clockOffset.current}/>}
            {order&&terminal&&panel==="full"&&!review&&<div className="finished">
              <b>{order.status==="DELIVERED"?"Delivered":"Cancelled"} · {order.restaurant.name} · ₹{order.payable}</b>
              <div className="row wrap"><button onClick={showOrders}>View receipt</button><button onClick={explore}>Try something new</button><button onClick={()=>setPanel("closed")}>Dismiss</button></div>
            </div>}
            {discover&&!review&&<NextMeal cart={cart} added={imported} exclude={order?.items.map(i=>i.name)??[]} close={()=>showNew(false)}/>}
          </fieldset>
          <div ref={end}/>
        </div>
        <div className="dock">
          {error && <p role="alert">{error}</p>}
          <div className="memory-actions">
          {order&&!terminal&&panel!=="full"&&<button disabled={busy} onClick={()=>{setPanel("full");requestAnimationFrame(()=>end.current?.scrollIntoView())}}>Track · {order.status.replaceAll("_"," ")}</button>}
          <button disabled={busy} onClick={showOrders}><Icon name="History"/>Previous orders</button>
          {!review&&!discover&&!(terminal&&panel==="full")&&<button disabled={busy} onClick={explore}><Icon name="Shuffle"/>Try something new</button>}
          </div>
          <Activity trace={trace} busy={busy} planning={planning} background={background}/>
          <div className="compose chat-box" role="group" aria-label="Chat composer">
            <textarea ref={editor} rows={1} aria-label="Message Genie" value={draft} maxLength={400}
              placeholder="Ask about a meal, taste or budget…"
              onChange={e => setDraft(e.target.value)}
              onKeyDown={e => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  sendDraft();
                }
              }}/>
            {page==="Genie"&&<Voice busy={busy} write={setDraft} draft={draft} reply={messages.slice().reverse().find(m=>m.type==="reply")?.text??""}/>}
            <div className="chat-actions">
              {external&&<select aria-label="AI sharing" value={mode} disabled={busy} onChange={e=>setMode(e.target.value as typeof mode)}>
            <option value="limited">AI · Food terms</option><option value="question">AI · Full question</option><option value="local">Local only</option></select>}
              {busy ? <button type="button" className="primary" aria-label="Stop reply" onClick={() => active.current?.abort()}><Icon name="Stop"/></button> :
                <button type="button" className="primary" onClick={sendDraft} disabled={!draft.trim()} aria-label="Send message">↑</button>}
            </div>
          </div>
          <div className="caption">
            <small>{!external?"AI providers off":mode==="local"?"Chat stays on this server":mode==="question"?"Gemini or Groq may receive your question. Leave out personal details.":"Only selected words go to Gemini or Groq"} · Simulated orders</small></div>
        </div>
      </section>
      <aside hidden={(page==="Evals"||page==="AI Safety Lab")&&!mobile} id="basket" aria-label="Shopping cart" className={mobile ? "open" : ""} onKeyDown={e => {
        if (e.key === "Escape" && mobile) {
          setMobile(false);
          document.querySelector<HTMLButtonElement>('[aria-controls="basket"]')?.focus();
        }
      }}>
        <div className="row"><h2><Icon name="Bag"/> Your cart <span>{count}</span></h2><button className="mobile" onClick={() => setMobile(false)}>Close</button></div>
        <p className="restrictions">Profile · {user.profile.diet} · {user.profile.allergens.length ? "No " + user.profile.allergens.join(", ") : "No exclusions"}</p>
        <fieldset disabled={busy}><Basket cart={cart} send={send}/></fieldset>
        <div className="balance">
          {cart&&<BillEditor key={cart.cartVersion} version={cart.cartVersion} total={cart.payable} seats={split?.seats??[]} applied={split} onChange={allocate}/>}
          <Budget cart={cart} saved={user.profile.budget}/>
          {cart?.safety.allowed && <button className="save-check" disabled={busy} onClick={() => send({ kind: "savings" })}>Check cart savings</button>}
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
  const changes = useRef<BroadcastChannel | null>(null);
  function update(next: User | null) {
    if (!next||user?.id!==next.id)sessionStorage.removeItem("thread");
    setUser(next);
    if(!isTrial())changes.current?.postMessage("account");
  }
  async function refresh() {
    try {
      const next = await api<User>("auth/me");
      setUser(next);
      return user?.id === next.id;
    } catch { setUser(null); return false; }
  }
  useEffect(() => {
    const channel = new BroadcastChannel("twiggy-updates");
    changes.current = channel;
    channel.onmessage = e => { if (!isTrial()&&e.data === "account") void refresh(); };
    void refresh();
    return () => { channel.close(); changes.current = null; };
  }, []);
  if (user === undefined) return <p role="status">Opening Twiggy Genie…</p>;
  return user ? <Chat key={JSON.stringify([user.id, user.name, user.profile])} user={user} onUser={update} refresh={refresh}/> :
    <Account onUser={update}/>;
}

createRoot(document.getElementById("root")!).render(<App/>);
