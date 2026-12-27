import type { Event, Choice, MatchInfo } from "../src/chat/contracts.js";
import type { Send } from "./cards.js";

export function FoodArt({ name }: { name: string }) {
  const roll = /dosa|roll|wrap/i.test(name);
  const sweet = /sweet|jamun|dessert|jalebi|kulfi/i.test(name);
  return <svg className="food-art" viewBox="0 0 108 90" role="img" aria-label="Illustrative serving">
    <ellipse cx="55" cy="51" rx="46" ry="32" fill="#e6bb8d"/>
    <ellipse cx="54" cy="46" rx="47" ry="33" fill="#fff9ec" stroke="#a75e32" strokeWidth="2"/>
    <ellipse cx="54" cy="46" rx="41" ry="28" fill={roll ? "#30614a" : sweet ? "#ffcc65" : "#eead44"}/>
    {roll ? <g transform="rotate(-24 52 41)">
      <rect x="17" y="25" width="77" height="27" rx="10" fill="#d27820"/>
      <rect x="17" y="25" width="77" height="21" rx="10" fill="#ffcb63"/>
      <ellipse cx="24" cy="39" rx="8" ry="13" fill="#b64419" stroke="#ffe78a" strokeWidth="3"/>
      <path d="M34 37l52-6M34 44l30-3" stroke="#d48225" strokeWidth="2"/>
      <circle cx="49" cy="65" r="10" stroke="#fff9ec" strokeWidth="3" fill="#ba471a"/>
      <circle cx="73" cy="62" r="10" stroke="#fff9ec" strokeWidth="3" fill="#f8dba3"/>
    </g> : <g>
      {Array.from({length: sweet ? 5 : 35}, (_, i) => {
        const angle = i * (sweet ? 1.257 : 2.4);
        const r = sweet ? 22 : Math.sqrt(i) * 5.5;
        return <ellipse key={i} cx={54 + Math.cos(angle)*r} cy={46 + Math.sin(angle)*r*.66}
          rx={sweet ? 10 : 5} ry={sweet ? 9 : 3} fill={sweet ? "#a8491c" : ["#fff2be","#cf581e","#ffdd84","#fbefce"][i%4]}/>;
      })}
      <path d="M52 48Q27 45 34 32Q51 30 52 48M54 48Q54 32 73 33Q75 47 54 48" fill="#397346"/>
    </g>}
  </svg>;
}

const rank = { fastestDelivery: "shortest ETA", lowestPrice: "lowest portion total", highestRating: "highest dish rating" };
function Why({ dish, info }: { dish: Choice; info: MatchInfo }) {
  return <details className="why"><summary>Why this dish?</summary>
    <p>Fits your diet and exclusions based on menu labels. Kitchen cross-contact is unknown.</p>
    <p>₹{dish.totalPrice} for {dish.quantity} leaves ₹{info.priceLimit - dish.totalPrice} of ₹{info.priceLimit} before any other items.</p>
    <p>Spice {dish.spice_level}/5 · selected range {info.minSpice ?? 0}–{info.maxSpice ?? 5}.
      {info.maxEta !== undefined && " Within your " + info.maxEta + " min limit."}</p>
    {dish.prepMinutes !== undefined && <p>{dish.prepMinutes} min prep + {dish.etaMinutes - dish.prepMinutes} min estimated travel.</p>}
    <p>Ranked by {rank[info.sort]} among eligible options. Badges compare this page only.</p>
  </details>;
}

type Props = Extract<Event, { type: "choices" }> & { send: Send; active: boolean };
export function Results({ items, swap, revision, send, info, active }: Props) {
  const fastest = Math.min(...items.map(i => i.etaMinutes));
  const cheapest = Math.min(...items.map(i => i.totalPrice));
  const highest = Math.max(...items.map(i => i.rating));
  return <section className="options" aria-label="Recommendations">
    <small>{active ? "Illustrations · Badges compare these options" : "Previous options · Search again to update"}</small>
    <div className="results">{items.map((item, i) => {
      const ref = { index: i + 1, revision };
      const best = item.etaMinutes === fastest ? "Fastest delivery" : item.totalPrice === cheapest ? "Lowest price" :
        item.rating === highest ? "Highest rated" : null;
      return <article key={item.id} className="dish">
        <div className="food-title">
          <FoodArt name={item.name}/>
          <div><button className="venue" disabled={!active} onClick={() => send({ kind: "menu", ...ref })}>{item.restaurant} ↗</button>
            <h3>{i + 1}. {item.name}</h3>
            <div className="facts"><b className={item.veg_type}>● {item.veg_type === "nonveg" ? "Non-veg" : item.veg_type === "veg" ? "Veg" : "Egg"}</b>
              <span>★ {item.rating}</span><span>{item.etaMinutes} min</span></div></div>
        </div>
        <div className="row"><span className="spice">Spice {item.spice_level}/5
          {[1,2,3,4,5].map(v => <i key={v} className={v <= item.spice_level ? "hot" : ""}/>)}</span>
          {items.length > 1 && best && <small className="award">{best}</small>}</div>
        <small>Listed allergens · {item.allergens.length ? item.allergens.join(", ").replaceAll("_"," ") : "None listed"}</small>
        {info && <Why dish={item} info={info}/>}
        <div className="row buy"><strong>{item.quantity} × ₹{item.price}</strong>
          <button className="add" disabled={!active} onClick={() => send({ kind: "select", ...ref })}>{swap ? "Replace" : "+ Add"} ₹{item.totalPrice}</button></div>
      </article>;
    })}</div>
    {info?.more && active && <button className="more" onClick={() => send({ kind: "more", revision })}>Show more dishes ↓</button>}
  </section>;
}
