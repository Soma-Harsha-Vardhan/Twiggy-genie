// The caller supplies only verified options. Preferences never relax eligibility.
export type Mood = "balanced" | "comfort" | "filling";
export type Candidate = { id: string; name: string; rating: number; totalPrice: number; etaMinutes: number };
export const families = [
  "biryani",
  "dosa",
  "rice",
  "noodles",
  "paneer",
  "chicken",
  "chaat",
  "idli",
  "roll",
  "paratha",
  "puri",
  "salad",
  "pav",
  "vada",
  "khichdi",
  "thali",
  "dal",
  "upma",
  "fish",
  "dessert",
] as const;
export const tidy = (s: string) =>
  s
    .toLowerCase()
    .replace(/\s*\([^()]+\)\s*$/, "")
    .trim();
export function belongs(name: string, family: string) {
  const key = tidy(name);
  if (family === "dessert") return /brownie|jamun|custard|rasmalai|chikki/.test(key);
  return (" " + key + " ").includes(" " + tidy(family) + " ");
}
export function typeOfDish(name: string) {
  return families.find((f) => belongs(name, f)) ?? tidy(name);
}
const styles = {
  comfort: /dal makhani|khichdi|paratha|butter|idli|dosa|chole|lemon rice|gulab jamun/i,
  filling: /biryani|paratha|bhature|dosa|khichdi|bowl|thali|noodles|fried rice|kathi roll/i,
};
export function decide<T extends Candidate>(
  rows: T[],
  mood: Mood,
  skip: string[],
  wait: number,
  priceFirst = false,
) {
  const pool = rows.filter(
    (r) => !skip.some((key) => belongs(r.name, key)) && (mood === "balanced" || styles[mood].test(r.name)),
  );
  if (!pool.length) return;
  const quick = (a: T, b: T) =>
    a.etaMinutes - b.etaMinutes ||
    b.rating - a.rating ||
    a.totalPrice - b.totalPrice ||
    a.id.localeCompare(b.id);
  const fastest = [...pool].sort(quick)[0]!;
  const shortlist = pool.filter((r) => r.etaMinutes <= fastest.etaMinutes + wait);
  const rated = (a: T, b: T) => b.rating - a.rating || a.totalPrice - b.totalPrice || quick(a, b);
  const value = (a: T, b: T) => a.totalPrice - b.totalPrice || rated(a, b);
  const winner = shortlist.sort(priceFirst ? value : rated)[0]!;
  const other = winner.id !== fastest.id ? fastest : shortlist.find((d) => tidy(d.name) !== tidy(winner.name));
  const reason =
    (priceFirst ? "Lowest price" : "Best rating") +
    (wait ? " within " + wait + " min of the fastest" : " among the fastest") +
    " " +
    (mood === "balanced" ? "matches" : mood === "comfort" ? "comfort picks" : "hearty picks") +
    ".";
  let trade = "";
  if (other) {
    const price = winner.totalPrice - other.totalPrice,
      time = winner.etaMinutes - other.etaMinutes,
      stars = winner.rating - other.rating;
    trade =
      "Compared with " +
      other.name +
      " · " +
      [
        price ? "₹" + Math.abs(price) + (price < 0 ? " less" : " more") : "same price",
        time ? Math.abs(time) + " min " + (time < 0 ? "faster" : "slower") : "same ETA",
        stars ? Math.abs(stars).toFixed(1) + (stars > 0 ? " higher rating" : " lower rating") : "same rating",
      ].join(", ") +
      ".";
  }
  return { winner, reason, trade, fastest, considered: shortlist.length, eligible: pool.length };
}
