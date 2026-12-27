import type { Choice } from "./contracts.js";

// Only correct familiar food spellings. Never guess money, allergy names, approvals or quantities.
const spellings = new Map<string, string>([
  ["spiciy", "spicy"],
  ["spciy", "spicy"],
  ["spiecy", "spicy"],
  ["spicey", "spicy"],
  ["spcy", "spicy"],
  ["biryanii", "biryani"],
  ["biriyani", "biryani"],
  ["biryaini", "biryani"],
  ["biryaniy", "biryani"],
  ["birynai", "biryani"],
  ["birayni", "biryani"],
  ["bryani", "biryani"],
  ["birani", "biryani"],
  ["chiken", "chicken"],
  ["chikcen", "chicken"],
  ["chikn", "chicken"],
  ["chickn", "chicken"],
  ["panner", "paneer"],
  ["paner", "paneer"],
  ["dosaa", "dosa"],
  ["dossa", "dosa"],
  ["dhosa", "dosa"],
  ["masla", "masala"],
  ["masalla", "masala"],
  ["noodels", "noodles"],
  ["noodls", "noodles"],
  ["affordble", "affordable"],
  ["cheep", "cheap"],
  ["vegitarians", "vegetarian"],
  ["vegitarian", "vegetarian"],
]);
export function foodSpelling(text: string) {
  return text.replace(/\b[a-z]+\b/g, (word) => spellings.get(word) ?? word);
}
export function question(text: string) {
  const q = text
    .replace(/^(?:could you |can you |please )(?=explain|describe|compare|tell me)/, "")
    .replace(/^(?:yeh? kya hai|yeh? kaunsa dish hai)$/, "what is this")
    .replace(/\bwhat(?:'s|s)\b/g, "what is")
    .replace(/\bhow much is left\b/, "what is my remaining budget");
  if (/^(?:hi+|hey|hello|namaste)(?:[, ]+(?:twiggy )?genie)?$/.test(q))
    return {
      kind: "ask",
      question: "Hi! I’m Genie. What are you craving? Tell me a dish, a budget or how soon you want to eat. I can also compare dishes and track an order.",
    };
  if (
    /^(help|what can you do|how does this work|who are you|how do i order)$/.test(
      q,
    )
  )
    return {
      kind: "ask",
      question:
        "I can find meals, compare options and track your order. Try “spicy veg under ₹300” or “dosa for two”. I’ll wait for your confirmation before ordering.",
    };
  if (/^(thanks|thank you|thank you genie|great thanks)$/.test(q))
    return { kind: "ask", question: "You’re welcome! Ask for a comparison or tell me what you’d like next." };
  if (
    /^(where is my (food|order)|where'?s my order|has my order arrived|when will my order arrive|track it)$/.test(
      q,
    )
  )
    return { kind: "track" };
  if (/^(what is (in )?my cart|cart mein kya hai|show (me )?my cart|what did i add)$/.test(q))
    return { kind: "view" };
  if (
    /^(how much (is left|can i (still )?spend|do i have left)|what is (my |the )?(remaining )?(budget|limit|cart total)|how much more can i spend)$/.test(
      q,
    )
  )
    return { kind: "insight", topic: "budget" };
  if (
    /^(compare( (them|these|the options|these options|all))?|which (one )?is (cheapest|fastest|best|better|the best|the cheapest|the fastest|highest rated)|what do you recommend from these|what is the difference|compare these dishes|which one should i pick)$/.test(
      q,
    )
  )
    return { kind: "insight", topic: "compare" };
  const which = q.match(
    /^(?:explain|describe|what is|tell me about|what is in|how much is|how spicy is) (?:the )?(?:option |dish )?(first|second|third|fourth|fifth|sixth|[1-6])(?: one| dish| option)?$/,
  );
  if (which)
    return {
      kind: "insight",
      topic: "detail",
      index:
        Number(which[1]) || ["", "first", "second", "third", "fourth", "fifth", "sixth"].indexOf(which[1]!),
    };
  if (
    /^(?:(?:what is|what is in|tell me (more )?about|describe|explain|how much is|how spicy is) (this|that|it|the dish)( dish| one| order| food| item)?|tell me more|is (it|this) (veg|vegetarian|spicy|safe|jain|nonveg)|does (it|this) (have|contain) [a-z ]+|what are the allergens|how long will (this|it) take)$/.test(
      q,
    )
  )
    return { kind: "insight", topic: "detail" };
  if (
    /^(what (do you recommend|should i (order|eat))|suggest something|surprise me|recommend something|show me your best dishes)$/.test(
      q,
    )
  )
    return { kind: "search", filters: { sortBy: "highestRating" } };
  return undefined;
}
export function describe(d: Choice) {
  return (
    d.name +
    " at " +
    d.restaurant +
    " is marked " +
    d.veg_type +
    ". " +
    d.quantity +
    " × ₹" +
    d.price +
    " = ₹" +
    d.totalPrice +
    " · " +
    d.etaMinutes +
    " min · " +
    d.rating +
    "/5 · spice " +
    d.spice_level +
    "/5. " +
    "Listed allergens: " +
    (d.allergens.join(", ") || "none listed") +
    ". Full ingredients and kitchen cross-contact are unknown."
  );
}
export function compare(items: Choice[]) {
  const pick = (score: (d: Choice) => number) => items.reduce((a, b) => (score(b) < score(a) ? b : a));
  const price = pick((d) => d.totalPrice),
    speed = pick((d) => d.etaMinutes),
    rating = pick((d) => -d.rating);
  const name = (d: Choice) => "#" + (items.indexOf(d) + 1) + " " + d.name;
  return (
    "Among these options, lowest price: " +
    name(price) +
    " (₹" +
    price.totalPrice +
    "). Fastest: " +
    name(speed) +
    " (" +
    speed.etaMinutes +
    " min). Highest rating: " +
    name(rating) +
    " (" +
    rating.rating +
    "/5)." +
    (speed.totalPrice > price.totalPrice && price.etaMinutes > speed.etaMinutes
      ? " Spending ₹" +
        (speed.totalPrice - price.totalPrice) +
        " more saves " +
        (price.etaMinutes - speed.etaMinutes) +
        " minutes."
      : "")
  );
}
