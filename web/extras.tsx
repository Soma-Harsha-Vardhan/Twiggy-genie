import { Icon } from "./icons.js";
import {Recorder} from "./recorder.js";
import { useState, useEffect, useRef } from "react";
import { api } from "./api.js";
import type { Kitchens } from "../src/dining.js";
import type { Cart } from "../src/chat/contracts.js";
import { mealAt, periods, shortlist,  type Period } from "./daypart.js";

export function MealBoard({ cart, imported }: { cart: Cart | undefined; imported: () => void }) {
  const [now, setNow] = useState(() => new Date());
  const [expanded, setExpanded] = useState(false);
  const [chosen, setChosen] = useState<Period>();
  const [menu, setMenu] = useState<Kitchens>();
  const [minutes, setMinutes] = useState(0);
  const [portions, setPortions] = useState(1);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    api<Kitchens>("dining/browse")
      .then((data) => {
        if (active) setMenu(data);
      })
      .catch(() => {
        if (active) setNote("Menu unavailable. Open Browse to retry.");
      });
    const timer = setInterval(() => setNow(new Date()), 30000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);
  const period = chosen ?? mealAt(now);
  const picks = menu && cart ? shortlist(menu, period, cart, portions, minutes || Infinity) : [];
  const ready = !!menu && !!cart;
  const symbol = period === "Breakfast" ? "Sunrise" : period === "Dinner" || period === "Late night" ? "Moon" : "Sun";
  const by = minutes
    ? new Date(now.getTime() + minutes * 60000).toLocaleTimeString("en-IN", {
        timeZone: "Asia/Kolkata",
        hour: "numeric",
        minute: "2-digit",
      })
    : "";
  async function add(d: (typeof picks)[number]) {
    setBusy(true);
    try {
      await api("cart/items", {
        dishId: d.id,
        quantity: portions,
        constraints: minutes ? { maxEtaMinutes: minutes } : {},
      });
      setNote("Added " + portions + " × " + d.name + ". Review your cart to continue.");
      imported();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Refresh the cart and retry.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="meal-board" aria-label="Meal planner">
      <button className="meal-toggle" type="button" aria-expanded={expanded} aria-controls="meal-choices"
        onClick={() => setExpanded(open => !open)}>
        <span className="meal-emblem"><Icon name={symbol}/></span>
        <span className="meal-title">{period} picks
          <small>{chosen ? "Selected meal" : "Now in India"}{picks.length > 0 && " · From ₹" + Math.min(...picks.map(p => p.total))}</small>
        </span>
        <span className="meal-count">{expanded ? "Hide" : !ready ? "View" : picks.length ? "View " + picks.length + (picks.length === 1 ? " pick" : " picks") : "Adjust"}<Icon name="Chevron"/></span>
      </button>
      <div id="meal-choices" hidden={!expanded}>
      <div className="row wrap">
        <h3>Plan your meal</h3>
        <div className="meal-tools">
          <select
            aria-label="Meal"
            value={chosen ?? ""}
            onChange={(e) => {
              setChosen((e.target.value || undefined) as Period | undefined);
              setNote("");
            }}
          >
            <option value="">Now</option>
            {periods.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
          <select
            aria-label="Portions"
            value={portions}
            onChange={(e) => {
              setPortions(+e.target.value);
              setNote("");
            }}
          >
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <option key={n} value={n}>
                {n} {n === 1 ? "portion" : "portions"}
              </option>
            ))}
          </select>
          <select
            aria-label="Time available"
            value={minutes}
            onChange={(e) => {
              setMinutes(+e.target.value);
              setNote("");
            }}
          >
            <option value={0}>Any ETA</option>
            {[20, 30, 45, 60].map((n) => (
              <option key={n} value={n}>
                {n} min
              </option>
            ))}
          </select>
        </div>
      </div>
      {minutes > 0 && (
        <small>
          Aim for {by} IST if ordered now. Adding a pick sets a {minutes} min cart limit.
        </small>
      )}
      {!menu || !cart ? (
        <p>{note || "Checking open kitchens…"}</p>
      ) : (
        <>
          {picks.length === 0 ? (
            <p>{cart.restaurant ? "No more picks fit this cart. Check your remaining budget and the current restaurant’s menu." :
              portions > 1 || minutes ? "No picks fit. Try one portion or a longer delivery window." :
              "No open kitchen matches your current limits. Check your profile budget or browse menus."}</p>
          ) : (
            <>
              <small>
                {picks[0]!.preferred ? period + " picks" : "Other matches"} · Each pick uses a different dish.
                Rankings exclude earlier picks.
              </small>
              <div className="meal-deck">
                {picks.map((d) => (
                  <article key={d.id}>
                    <span>{d.label}</span>
                    <b>{d.name}</b>
                    <small>
                      {d.venue} · ★ {d.rating}
                    </small>
                    <small>
                      {d.diet} · Spice {d.spice}/5 · {d.eta} min
                    </small>
                    <small>Allergens · {d.allergens.join(", ").replaceAll("_", " ") || "None listed"}</small>
                    <button disabled={busy} onClick={() => add(d)}>
                      + Add {portions} · ₹{d.total}
                    </button>
                  </article>
                ))}
              </div>
            </>
          )}
          <div role="status">{note}</div>
        </>
      )}
      </div>
    </section>
  );
}

type Recognition = {
  lang: string;
  start: () => void;
  abort: () => void;
  onend: () => void;
  onerror: (event: { error: string }) => void;
  onresult: (e: { results: { transcript: string }[][] }) => void;
};
type Engine = new () => Recognition;
export function Voice({
  busy,
  draft,
  reply,
  write,
}: {
  busy: boolean;
  draft: string;
  reply: string;
  write: (text: string) => void;
}) {
  const [recording, setRecording] = useState(false);
  const [message, setMessage] = useState("");
  const [reading, setReading] = useState(false);
  const active = useRef<Recognition | null>(null);
  const apiWindow = window as Window & { SpeechRecognition?: Engine; webkitSpeechRecognition?: Engine };
  const Engine = apiWindow.SpeechRecognition ?? apiWindow.webkitSpeechRecognition;
  const pending = useRef(0);
  const latest = useRef(draft);
  latest.current = draft;
  const fallback = /Win/i.test(navigator.platform)
    ? "Click the message box and press Windows + H."
    : "Use keyboard dictation in the message box.";
  function stop() {
    pending.current++;
    const r = active.current;
    active.current = null;
    r?.abort();
  }
  useEffect(
    () => () => {
      stop();
      window.speechSynthesis?.cancel();
    },
    [],
  );
  useEffect(() => {
    if (busy || draft) {
      stop();
      setRecording(false);
      if (busy) setMessage("");
    }
  }, [busy, draft]);
  async function listen() {
    if (recording) {
      stop();
      setRecording(false);
      setMessage("");
      return;
    }
    if (!Engine || !window.isSecureContext) {
      document.querySelector<HTMLInputElement>('[aria-label="Message Genie"]')?.focus();
      setMessage(fallback);
      return;
    }
    const id = ++pending.current;
    const current = () => pending.current === id;
    function finish(note: string) {
      if (!current()) return;
      stop();
      setRecording(false);
      setMessage(note);
    }
    const fail = (code: string) => {
      const errors: Record<string, string> = {
        "not-allowed": "Allow microphone access for this site and in system settings.",
        NotAllowedError: "Allow microphone access for this site and in system settings.",
        "audio-capture": "Check the selected microphone or close other recording apps.",
        NotFoundError: "No microphone detected. Connect a microphone.",
        NotReadableError: "Microphone busy. Close other recording apps.",
        "no-speech": "No speech detected. Try again.",
        network: "Speech service unreachable. Try Record voice.",
        "service-not-allowed": "Browser speech recognition is blocked.",
      };
      finish((errors[code] ?? "Speech recognition unavailable.") + " " + fallback);
    };
    window.speechSynthesis?.cancel();
    setReading(false);
    setRecording(true);
    setMessage("Checking microphone…");
    try {
      // Request access only on the user's click and release all test tracks immediately.
      if (navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((track) => track.stop());
      }
      if (!current()) return;
      const r = new Engine();
      active.current = r;
      r.lang = "en-IN";
      r.onresult = (e) => {
        if (!current()) return;
        const words = e.results[0]?.[0]?.transcript.trim();
        if (!words) return fail("no-speech");
        if (latest.current) return finish("Kept your typed message.");
        finish("Check the draft before sending.");
        write(words.slice(0, 400));
      };
      r.onerror = (event) => fail(event.error);
      r.onend = () => finish("No speech captured. " + fallback);
      setMessage("Listening…");
      r.start();
    } catch (e) {
      fail(e instanceof Error ? e.name : "");
    }
  }
  function speak() {
    window.speechSynthesis.cancel();
    if (reading) {
      setReading(false);
      return;
    }
    const u = new SpeechSynthesisUtterance(reply);
    u.lang = "en-IN";
    u.onend = u.onerror = () => setReading(false);
    setReading(true);
    window.speechSynthesis.speak(u);
  }
  return (
    <>
    <div className="voice-tools">
      <Recorder write={write} disabled={busy||recording||!!draft}/>
      {
        <button
          type="button"
          disabled={busy || (!!draft && !recording)}
          onClick={listen}
          title={recording ? "Stop mic" : Engine ? "Dictate into an empty draft" : "Voice help"}
        >
          <Icon name={recording ? "Stop" : "Sound"}/>{recording ? "Stop mic" : Engine ? "Dictate" : "Voice help"}
        </button>
      }
      {window.speechSynthesis && (
        <button type="button" onClick={speak} disabled={recording || (!reply && !reading)} title={reading ? "Stop audio" : reply ? "Read aloud" : "Read aloud after Genie replies"}>
          <Icon name={reading ? "Stop" : "Speaker"}/>{reading ? "Stop audio" : "Read aloud"}
        </button>
      )}
    </div>
    <small className="voice-hint" role="status">{message || (Engine ? "Browser may process voice online." : fallback)}</small>
    </>
  );
}
