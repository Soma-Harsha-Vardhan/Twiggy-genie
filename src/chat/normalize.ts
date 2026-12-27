const amounts: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90, ek: 1, do: 2, teen: 3, chaar: 4, paanch: 5,
  das: 10, tees: 30, sau: 100, first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6,
  pehla: 1, dusra: 2, teesra: 3,
};

export function normalize(raw: string) {
  return raw.normalize("NFKC").toLowerCase().replace(/[’‘]/g, "'")
    .replace(/\bi'm\b/g, "i am").replace(/\bi'd like\b/g, "i want").replace(/\bi'll have\b/g, "get me")
    .replace(/\b(?:don't|dont)\b/g, "do not").replace(/\b(?:can't|cannot) (?:eat|have)\b/g, "avoid")
    .replace(/\bdo not (?:include|add|want|put) (?!to cart\b)/g, "without ")
    .replace(/\b(?:pure veg|vegetarians?)\b/g, "vegetarian")
    .replace(/\b(?:rs|inr)(?=\b|\d)\.?\s*(?=\d|[a-z])/g, "₹").replace(/\b(?:rupees?|rupaye|rupay|rupaiye)\b/g, "rupees")
    .replace(/\b(?:no meat|meat[- ]free|without meat)\b/g, "vegetarian")
    .replace(/\b(?:non[- ]?vegetarian|non veg)\b/g, "nonveg")
    .replace(/\b(?:i'm|i am) (?:a )?vegetarian\b/g, "vegetarian")
    .replace(/(\d),(?=\d{3}\b)/g, "$1").replace(/[;:!?“”"]/g, " ")
    .replace(/\.(?!\d)/g, " ").replace(/\s+/g, " ").replace(/,+$/, "").trim();
}

// Extract the restaurant phrase before converting numbers, so a venue keeps its actual name.
export function numbers(text: string) {
  return text.replace(/\bdo (?=you|i|we|they)\b/g, " ").replace(/\bkar do$/, "karo").replace(/\b(first|second|third) one$/, "$1")
    .replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[ -](one|two|three|four|five|six|seven|eight|nine)\b/g,
      (_, tens, ones) => String(amounts[tens]! + amounts[ones]!))
    .replace(/\b[a-z]+\b/g, word => Object.hasOwn(amounts, word) ? String(amounts[word]) : word)
    .replace(/\b(\d+) (hundred|thousand|100)(?: (?:and )?(\d{1,2})\b)?/g,
      (_, n, scale, extra) => String(Number(n) * (scale === "thousand" ? 1000 : 100) + Number(extra ?? 0)))
    .replace(/(\d+) rupees\b/g, "$1").replace(/\bhalf (?:an |a )?hour\b/g, "30 minutes")
    .replace(/\b(\d+)\s*(?:hours?|hrs?)\b/g, (_, hours) => Number(hours) * 60 + " minutes")
    .replace(/\b(?:arriving|delivered|reach(?:es)?|delivery|arrives?)\s+(?:within|in|by)\b/g, "in")
    .replace(/\b(?:in|within) (?:the )?next\b/g, "in")
    .replace(/\b(\d+)[ -]?(?:minutes?|mins?)\b/g, "$1 minutes")
    .replace(/\b(?:no more than|not more than|at or below)\b/g, "at most");
}
