import { useState, type FormEvent } from "react";
import { api, type User } from "./api.js";
import { Plate } from "./plate.js";

export function Logo() {
  return <div className="logo"><span aria-hidden="true">✦</span>Twiggy <em>Genie</em></div>;
}
const cities = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const labels = ["peanut", "tree_nut", "egg", "dairy", "gluten", "soy", "shellfish"];
function Fields({ user }: { user?: User | undefined }) {
  const p = user?.profile;
  return <>
    <label>Name<input required maxLength={100} name="name" autoComplete="name" defaultValue={user?.name}/></label>
    <div className="pair">
      <label>City<select name="city" defaultValue={p?.city}>{cities.map(c => <option key={c}>{c}</option>)}</select></label>
      <label>Budget (₹)<input name="budget" type="number" min={1} max={2147483647} required defaultValue={p?.budget ?? 500}/></label>
    </div>
    <label>Delivery address · optional<input name="address" maxLength={500} autoComplete="street-address" defaultValue={p?.address ?? ""}/></label>
    <label>Diet<select name="diet" defaultValue={p?.diet}>
      <option value="veg">Vegetarian</option><option value="jain">Jain</option>
      <option value="eggetarian">Eggetarian</option><option value="nonveg">Non-vegetarian</option>
    </select></label>
    <fieldset><legend>Allergens to exclude</legend><div className="chips">
      {labels.map(label => <label key={label}><input type="checkbox" name="allergens" value={label}
        defaultChecked={p?.allergens.some(a => a === label)}/><span>{label.replace("_", " ")}</span></label>)}
    </div></fieldset>
  </>;
}

export function Account({ user, onUser }: { user?: User; onUser: (user: User) => void }) {
  const [signup, setSignup] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [visible, setVisible] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const profile = {
      budget: Number(data.get("budget")), diet: data.get("diet"), city: data.get("city"),
      allergens: data.getAll("allergens"), address: data.get("address") || (user ? null : undefined),
    };
    const name = data.get("name");
    setBusy(true);
    setError("");
    try {
      if (user) {
        await api("profile", { name, ...profile }, "PATCH");
        onUser(await api<User>("auth/me"));
      } else {
        const credentials = { email: data.get("email"), password: data.get("password") };
        if (signup) await api("auth/register", { ...credentials, name, profile });
        onUser((await api<{ user: User }>("auth/login", credentials)).user);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't reach Twiggy. Try again.");
    } finally { setBusy(false); }
  }

  const form = <form className="account" onSubmit={submit}>
    <h2>{user ? "Your preferences" : signup ? "Create an account" : "Welcome back"}</h2>
    <p>{user ? "Your restrictions apply to every order." : signup ? "Tell Genie what works for you." : "Sign in to pick up where you left off."}</p>
    {!user && <>
      <label>Email address<input type="email" name="email" autoComplete="email" placeholder="you@example.com" required/></label>
      <div className="password"><label>Password<input name="password" type={visible ? "text" : "password"} autoComplete={signup ? "new-password" : "current-password"}
        placeholder={signup ? "At least 15 characters" : "Enter your password"} minLength={signup ? 15 : 1} maxLength={128} required/></label>
        <button type="button" aria-pressed={visible} aria-label="Show password" onClick={() => setVisible(!visible)}>{visible ? "Hide" : "Show"}</button></div>
    </>}
    {(user || signup) && <Fields user={user}/>}
    {error && <p role="alert">{error}</p>}
    <button className="primary" disabled={busy}>{busy ? "Please wait…" : user ? "Save changes" : signup ? "Create account →" : "Sign in →"}</button>
    {!user && <div className="toggle">{signup ? "Already registered?" : "New to Twiggy?"} <button type="button" onClick={() => {
      setError(""); setVisible(false); setSignup(!signup);
    }}>{signup ? "Sign in" : "Create an account"}</button></div>}
  </form>;
  if (user) return form;
  return <main className="welcome">
    <section className="cover">
      <Logo/>
      <div className="pitch"><h1>Good food,<br/><i>one chat away.</i></h1>
        <p>Find a dish that fits your taste, your diet and your budget.</p></div>
      <Plate/>
    </section>
    <section className="signin">{form}<small>Simulated ordering · No payments or deliveries</small></section>
  </main>;
}
