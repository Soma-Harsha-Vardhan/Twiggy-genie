import { Evals } from "./evals.js";
import { useRef, useState, type FormEvent } from "react";
import { Icon } from "./icons.js";
import { tryDemo, api, type User } from "./api.js";
import { Plate } from "./plate.js";

export function Logo() {
  return (
    <div className="logo">
      <span aria-hidden="true">✦</span>Twiggy <em>Genie</em>
    </div>
  );
}
const cities = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const labels = ["peanut", "tree_nut", "egg", "dairy", "gluten", "soy", "shellfish"];
function Fields({ user, demo }: { demo?: boolean; user?: User | undefined }) {
  const p = user?.profile;
  return (
    <>
      {!demo && (
        <label>
          Name
          <input required maxLength={100} name="name" autoComplete="name" defaultValue={user?.name} />
        </label>
      )}
      <div className="pair">
        <label>
          City
          <select name="city" defaultValue={p?.city}>
            {cities.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>
          Budget (₹)
          <input name="budget" type="number" min={1} max={2147483647} required defaultValue={p?.budget ?? 500} />
        </label>
      </div>
      {!demo && (
        <label>
          Delivery address · optional
          <input name="address" maxLength={500} autoComplete="street-address" defaultValue={p?.address ?? ""} />
        </label>
      )}
      <label>
        Diet
        <select name="diet" defaultValue={p?.diet}>
          <option value="veg">Vegetarian</option>
          <option value="jain">Jain</option>
          <option value="eggetarian">Eggetarian</option>
          <option value="nonveg">Non-vegetarian</option>
        </select>
      </label>
      <fieldset>
        <legend>Allergens to exclude</legend>
        <div className="chips">
          {labels.map((label) => (
            <label key={label}>
              <input
                type="checkbox"
                name="allergens"
                value={label}
                defaultChecked={p?.allergens.some((a) => a === label)}
              />
              <span>{label.replace("_", " ")}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </>
  );
}

export function Account({ user, onUser }: { user?: User; onUser: (user: User) => void }) {
  const report = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState(location.hash.startsWith("#join=") ? "Quick demo" : "Sign in");
  const signup = tab === "Create account";
  const demo = !user && tab === "Quick demo";
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [visible, setVisible] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const profile = {
      budget: Number(data.get("budget")),
      diet: data.get("diet"),
      city: data.get("city"),
      allergens: data.getAll("allergens"),
      address: data.get("address") || (user ? null : undefined),
    };
    const name = data.get("name");
    setBusy(true);
    setError("");
    try {
      if (demo) {
        onUser(await tryDemo(profile));
      } else if (user) {
        await api("profile", { name, ...profile }, "PATCH");
        onUser(await api<User>("auth/me"));
      } else {
        const credentials = { email: data.get("email"), password: data.get("password") };
        if (signup) await api("auth/register", { ...credentials, name, profile });
        onUser((await api<{ user: User }>("auth/login", credentials)).user);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't reach Twiggy. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const form = (
    <form key={tab} className="account" onSubmit={submit}>
      {!user && (
        <div className="tabs">
          {["Quick demo", "Sign in", "Create account"].map((item) => (
            <button
              type="button"
              key={item}
              disabled={busy}
              aria-pressed={item === tab}
              onClick={() => {
                setTab(item);
                setError("");
                setVisible(false);
              }}
            >
              {item}
            </button>
          ))}
        </div>
      )}
      <h2>
        {user ? "Your preferences" : demo ? "Set your table" : signup ? "Create an account" : "Welcome back"}
      </h2>
      <p>
        {user
          ? "Your restrictions apply to every order."
          : demo
            ? "Try a fresh profile. Refreshing ends this demo."
            : signup
              ? "Tell Genie what works for you."
              : "Sign in to pick up where you left off."}
      </p>
      {!user && !demo && (
        <>
          <label>
            Email address
            <input type="email" name="email" autoComplete="email" placeholder="you@example.com" required />
          </label>
          <div className="password">
            <label>
              Password
              <input
                name="password"
                type={visible ? "text" : "password"}
                autoComplete={signup ? "new-password" : "current-password"}
                placeholder={signup ? "At least 15 characters" : "Enter your password"}
                minLength={signup ? 15 : 1}
                maxLength={128}
                required
              />
            </label>
            <button
              type="button"
              aria-pressed={visible}
              aria-label="Show password"
              onClick={() => setVisible(!visible)}
            >
              {visible ? "Hide" : "Show"}
            </button>
          </div>
        </>
      )}
      {(user || signup || demo) && <Fields user={user} demo={demo} />}
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy}>
        {busy
          ? "Please wait…"
          : user
            ? "Save changes"
            : demo
              ? "Start demo →"
              : signup
                ? "Create account →"
                : "Sign in →"}
      </button>
    </form>
  );
  if (user) return form;
  return (
    <main className="landing">
      <div className="mast">
        <Logo />
        <button className="report-link" onClick={() => report.current?.showModal()}>
          <Icon name="Evals" /> Evaluation report ↗
        </button>
      </div>
      <dialog ref={report} className="report-dialog">
        <button onClick={() => report.current?.close()}>Close report ×</button>
        <Evals publicView />
      </dialog>
      <div className="entry">
        <section className="intro">
          <div className="eyebrow">A personal food assistant</div>
          <h1>
            Big cravings.
            <br />
            <i>Little details.</i>
          </h1>
          <p>Ask in English or Hinglish. Genie checks the menu against your diet, budget and delivery time.</p>
          <div className="art">
            <Plate />
            <span className="floating">
              <Icon name="Groups" /> Order together
            </span>
            <span className="floating">
              <Icon name="Shield" /> Menu labels checked
            </span>
          </div>
        </section>
        <section className="gate">
          {location.hash.startsWith("#join=") && (
            <p className="notice">You’re invited to a group order. Start a demo or sign in to join.</p>
          )}
          {form}
          <small>No payments or real deliveries</small>
        </section>
      </div>
      <div className="footstats">
        {["6 cities", "120 restaurants", "3,000 dishes", "8 MCP tools"].map((stat) => (
          <span key={stat}>{stat}</span>
        ))}
      </div>
    </main>
  );
}
