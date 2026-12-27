import { z } from "zod";
import { foodSpelling } from "./questions.js";
import { normalize } from "./normalize.js";
import { planSchema, type Plan } from "./plan.js";

// Only read-only suggestions. Money, portions, exclusions and deadlines stay local.
export const proposal = z.strictObject({
  kind: z.enum(["search", "clarify"]),
  dish: z.string().max(64),
  rank: z.enum(["default", "fastest", "cheapest", "rating"]),
  heat: z.enum(["default", "mild", "spicy"]),
});

const food = new Set(
  (
    "dosa mysore masala idli sambar rice lemon fried paneer chicken biryani dum " +
    "pav bhaji vada medu chaat curry tikka salad noodles hakka chilli manchurian upma " +
    "roll kathi chole bhature khichdi dal roti naan paratha rajma samosa kulfi jamun gulab"
  ).split(" "),
);
const language = new Set(
  (
    "i am an craving really would love like want need feel in the mood for some something " +
    "please if possible prefer it to be with a bit of that is tastes can you bring me " +
    "get order find suggest show recommend food dinner lunch snack light meal that arrives " +
    "and but as soon as possible quick quickly quickish fast fastest speed priority delivery " +
    "cheap cheaper cheapest affordable value money low cost budget friendly best highest rated rating top " +
    "spicy mild hot fiery kick heat gentle mildest too much less same those these instead options " +
    "mujhe kuch chahiye khana mein ka man mann hai wala wali aur bhi jo ho " +
    "jaldi aaye mile dikhao sabse sasta sasti kam daam swad teekha tikha teekhi thoda " +
    "chinese south north indian street healthy desserts dessert"
  ).split(" "),
);
// Food labels used for projection are food terms, never restaurant descriptions.
const menuWords = new Set([
  ...food,
  ...`chettinad rava kung pao schezwan egg mutton hyderabadi pani puri dabeli bhel sprouts millet grilled
bowl quinoa rasmalai fruit custard chikki chocolate brownie jeera makhani aloo rogan josh butter
kadai thali fish fry crab prawn prawns pizza burger sushi pasta sandwich pulao poha curry uttapam
yoghurt chutney sambhar chaat`.split(/\s+/),
]);
const conversation = new Set([
  ..."bored tired sick eating every day what else anything other than except had already extremely just came back college class bad day personally choose pick decide hearty filling hungry".split(" "),
  ...language,
  ..."does do know about are prepare prepared typical plain made have type can soft sour smoky different texture authentic origin ingredients ingredient describe spicy taste tastes taste vegetarianism would looking arrive arrives take forever quick minutes without breakfast brunch supper good great amazing nice tasty delicious popular favourite favorite best reviewed reviews well highly high ratings stars excellent brilliant score scores loved awesome recommend recommendations ideas tasty today right now hungry starving seriously fancy after before work class meeting hurry soonest urgent saves save prefer instead switch sort rank by lower price fastest quickest fastest faster cheaper better speed money spend how much left fit pocket friendly tight wallet budget value why what whats when where tell about explain difference between made cooked taste texture traditional usually generally which these those them this that compare same again please give us first second third fourth fifth sixth dish dishes choices option list filling hearty comfort comforting crunchy crispy sweet tangy rich big small fresh warm refreshing lunch time kya hai farak batao bataiye abhi badhiya badiya accha achha achi bhook lagi badhiya khane ka swaad kaisa hai sabse jaldi mast kuch zyada halka khaun dopahar".split(
    " ",
  ),
]);
export function projectWords(text: string) {
  const words = text
    .replace(/\b(?:what's|whats)\b/g, "what is")
    .replace(/\b(?:it|that)'s\b/g, "it is")
    .replace(
      /\b(?:for|serve) (?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)(?: (?:people|persons|guests|diners))?\b/g,
      " ",
    )
    .replace(
      /\b(?:no|without|avoid|bina) (?:peanuts?|tree nuts?|gluten|dairy|soy|eggs?|shellfish|moongfali)(?: ke)?\b/g,
      " ",
    )
    .replace(
      /\b(?:vegetarian|veg|nonveg|jain|eggetarian|rupees|under|below|within|minutes?|mins?|hundred|thousand|one|two|three|four|five|six|seven|eight|nine|ten)\b/g,
      " ",
    )
    .replace(/[₹,\d-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const tokens = words.split(" ");
  const names = tokens.filter((t) => menuWords.has(t));
  const dish = names.join(" ");
  return {
    words,
    short: tokens.filter((t) => menuWords.has(t) || conversation.has(t)).join(" "),
    dish: words.includes(dish) ? dish : "",
  };
}
const complexity =
  /\b(craving|mood|would love|prefer|possible|priority|quick\w*|affordable|value|fiery|gentle|kick|jaldi|sabse|mann?|instead|those|these)\b/;

export type Task = { words: string; dish: string; followUp: boolean; assistant?: boolean };
type Search = Extract<Plan, { kind: "search" }>;

// Reconstruct from a closed vocabulary. Never forward the original message, profile or history.
export function minimize(raw: string, local: Plan, followUp: boolean, preferAI = false): Task | undefined {
  if (local.kind !== "search" || local.filters.restaurantName || raw.length > 240) return;
  const text = foodSpelling(normalize(raw)).replace(/\b(dosa|idli|biryani|samosa)s\b/g, "$1");
  if (
    /[^a-z0-9₹ ,.-]|\d{5}|\b(cancel|approve|confirm|checkout|address|allerg\w*|not|never|mat|nahi|yes|or)\b/.test(
      text,
    )
  )
    return;
  const f = local.filters;
  const combined =
    [
      f.priceBelow ?? f.maxPrice,
      f.maxEtaMinutes,
      f.minSpiceLevel ?? f.maxSpiceLevel,
      f.excludeAllergens?.length,
      f.diet,
      f.quantity > 1 || undefined,
    ].filter(Boolean).length >= 3;
  if (!preferAI && !combined && !complexity.test(text)) return;
  // Known restrictions have already been parsed by the deterministic planner.
  const words = text
    .replace(
      /\bfor (?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)(?: (?:people|persons|guests|diners))?\b/g,
      " ",
    )
    .replace(
      /\b(?:no|without|avoid|bina) (?:peanuts?|tree nuts?|gluten|dairy|soy|eggs?|shellfish|moongfali)(?: ke)?\b/g,
      " ",
    )
    .replace(
      /\b(veg|vegetarian|jain|nonveg|eggetarian|under|below|within|up to|less than|at most|minutes?|mins?|rupees|se kam|ke andar|tak|in|one|two|three|four|five|hundred|thirty|do|ek|teen|sau)\b/g,
      " ",
    )
    .replace(/[₹,\d-]/g, " ")
    .trim()
    .split(/\s+/);
  if (words.length > 32 || words.some((word) => !language.has(word) && !food.has(word))) return;
  if (!words.join("").length) return;
  const dish = words.filter((word) => food.has(word)).join(" ");
  // Avoid treating two different food targets as one editable name.
  if (dish.length > 64 || (dish && !words.join(" ").includes(dish))) return;
  return { words: words.join(" "), dish, followUp };
}

const rankWords = {
  cheapest: /\b(cheap|cheaper|cheapest|affordable|value|cost|sasta|sasti|daam)\b/,
  rating: /\b(rating|rated)\b/,
  fastest: /\b(quick\w*|fast|fastest|soon|speed|jaldi)\b/,
};
const heatWords = {
  spicy: /\b(spicy|fiery|hot|kick|teekha|teekhi|tikha)\b/,
  mild: /\b(mild|mildest|gentle)\b/,
};
const sorts = { cheapest: "lowestPrice", rating: "highestRating", fastest: "fastestDelivery" } as const;

export function reconcile(local: Search, task: Task, raw: unknown): Search | "clarify" | undefined {
  const parsed = proposal.safeParse(raw);
  if (!parsed.success) return;
  const { kind, dish, rank, heat } = parsed.data;
  if (kind === "clarify") return "clarify";
  if (
    dish !== task.dish ||
    (rank !== "default" && !rankWords[rank].test(task.words)) ||
    (heat !== "default" && !heatWords[heat].test(task.words))
  )
    return;
  const filters = { ...local.filters };
  if (dish) filters.dishName = dish;
  else delete filters.dishName;
  if (rank !== "default") {
    if (/\bfastest\b/.test(task.words) && rank !== "fastest") return;
    if (filters.sortBy && filters.sortBy !== "fastestDelivery" && filters.sortBy !== sorts[rank]) return;
    filters.sortBy = sorts[rank];
  }
  if (heat === "spicy") filters.minSpiceLevel = 4;
  if (heat === "mild") filters.maxSpiceLevel = 2;
  if ((filters.minSpiceLevel ?? 0) > (filters.maxSpiceLevel ?? 5)) return;
  if (
    !dish &&
    !task.followUp &&
    !filters.cuisine &&
    !filters.diet &&
    !filters.minSpiceLevel &&
    filters.maxSpiceLevel === undefined &&
    !filters.priceBelow &&
    !filters.maxPrice &&
    rank === "default"
  )
    return;
  const checked = planSchema.safeParse({ kind: "search", filters });
  return checked.success && checked.data.kind === "search" ? checked.data : undefined;
}
