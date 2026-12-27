import { normalize, numbers } from "./normalize.js";
import {pickFromMenu,preference} from "./pick-chat.js";
import {decide} from "./pick.js";
import { compare, describe } from "./questions.js";
import { Rejection } from "./client.js";
import { randomUUID } from "node:crypto";
import { tighten } from "../commerce/rules.js";
import { Checkout } from "./checkout.js";
import type { Action, Call, Cart, Choice, Emit, Receipt } from "./contracts.js";
import { limits, plan, refinesSearch, type Filters, type Plan } from "./plan.js";
import { recommendations, type List, type Preferences } from "./recommend.js";

type Edit = Extract<Plan, { kind: "set" | "remove" | "swap" }>;

export class Conversation {
  constructor(private readonly profile: Preferences) {}
  decision: { receipt: Receipt; filters: Filters } | undefined;
  offer: { revision: string; key: string; proposedAdd?: Record<string, unknown> } | undefined;
  readonly checkout = new Checkout();
  list: List | undefined;
  alternative: Filters | undefined;
  question: { change: Edit; version: number } | undefined;
  choosingMenu = false;
  private portionSearch: Filters | undefined;
  requestedQuantity: number | undefined;
  focus: Choice | undefined;
  lastOrder: string | undefined;
  private avoid: string[]=[];


  async turn(input: Action, call: Call, emit: Emit, planned?: Plan) {
    const state = this;
    const reply = (text: string, code = "OK") => emit({ type: "reply", text, code });
    const ask = (text: string) => {
      if (!this.choosingMenu && input.kind === "message") this.list = undefined;
      reply(text, "CLARIFY");
    };
    const cart = async () => {
      const current = await call("view_cart", {});
      emit({ type: "cart", cart: current });
      return current;
    };
    const mutate = async (args: Record<string, unknown>) => {
      const updated = await call("add_to_cart", args);
      emit({ type: "cart", cart: updated });
      if (this.list?.replace || args.operation === "clear") this.list = undefined;
      const line = updated.items.find(i => i.dishId === (args.replacementDishId ?? args.dishId));
      const detail = line ? line.quantity + " × " + line.name : args.operation === "remove" ? "Item removed" : "Cart cleared";
      reply("Cart updated. " + detail + ". Total ₹" + updated.payable + " · ₹" + updated.remaining +
        " left. " + (updated.items.length ? "Review when you're ready." : "What would you like to try?"), "UPDATED");
    };
    if (input.kind === "sync") {
      const current = await cart();
      emit({ type: "review", review: this.checkout.current(current.cartVersion) });
      if (!input.cartOnly && this.lastOrder) emit({ type: "order", order: await call("track_order", { orderId: this.lastOrder }) });
      return;
    }
    const offer = this.offer;
    const context = this.decision;
    this.offer = undefined;
    this.decision = undefined;
    emit({ type: "review", review: null });
    const question = this.question;
    const choosingMenu = this.choosingMenu;
    this.choosingMenu = false;
    const pendingSearch = this.portionSearch;
    this.portionSearch = undefined;
    const requested = this.requestedQuantity;
    this.requestedQuantity = undefined;
    this.question = undefined;
    if (input.kind === "approve") {
      const id = await this.checkout.approve(input, call, emit);
      if (id) {
        this.lastOrder = id;
        this.list = undefined;
        await cart();
        emit({ type: "order", order: await call("track_order", { orderId: id }) });
      }
      return;
    }
    this.checkout.discard();
    // Only the next direct answer can resume a search. Never interpret it as an item index.
    const answer = pendingSearch && input.kind === "message"
      ? numbers(normalize(input.text)).match(/^(?:(?:quantity|qty) )?(\d+)(?: portions?)?$/)
      : undefined;
    let intent = input.kind === "message" ? planned ?? plan(input.text) : input;
    if (pendingSearch && answer) {
      const quantity = Number(answer[1]);
      intent = quantity >= 1 && quantity <= 20
        ? { kind: "search", filters: { ...pendingSearch, quantity } }
        : { kind: "ask", question: "How many portions do you want, from 1 to 20?", portionSearch: pendingSearch };
    }
    const alternative = this.alternative;
    this.alternative = undefined;
    const focused = this.focus;
    this.focus = undefined;
    const discover = async (filters: Filters, previous?: List) => {
      this.list = undefined;
      this.list = await recommendations(filters, this.profile, call, event => {
        if (event.type === "reply") {
          if (event.decision) this.decision = { receipt: event.decision, filters };
          const { dishName, cuisine, restaurantName, ...rest } = filters;
          if (event.code === "NO_MATCH" && (dishName || cuisine || restaurantName)) {
            const related = event.reason==="DISH" && dishName?.includes("chicken biryani") && this.profile.diet==="nonveg";
            this.alternative = { ...rest, ...(related?{dishName:"chicken"}:{}), page: 1 };
            if(related) return emit({...event,alternatives:true,text:"I couldn’t find chicken biryani here. Would you like other chicken dishes for the same number of portions and the same limits?"});
            return emit({ ...event, alternatives: true });
          }
        }
        emit(event);
      }, previous);
    };
    switch (intent.kind) {
      case "guide": {
        this.decision=context;
        this.focus=focused;
        this.alternative=alternative;
        return reply("Food guide · "+intent.text+" This is a general description. Check the listing for this kitchen’s details.", "GUIDE");
      }
      case "rerank": {
        if (!this.list || this.list.replace || this.list.revision!==intent.revision)
          return ask("Those results have changed. Please use the latest list.");
        return discover({...this.list.filters,sortBy:intent.sort,page:1});
      }
      case "insight": {
        this.decision = context;
        this.alternative = alternative;
        this.focus = focused;
        if (intent.topic === "budget") {
          const c = await cart();
          return reply(
            "Your cart is ₹" +
              c.payable +
              " against a ₹" +
              c.budget +
              " limit. " +
              (c.exceeded ? "You’re ₹" + c.exceeded + " over budget." : "You have ₹" + c.remaining + " left."),
            "EXPLAINED",
          );
        }
        const options = this.list?.items ?? [];
        if (intent.topic === "compare")
          return reply(
            options.length > 1
              ? compare(options)
              : "I need two or more options to compare. Try a cuisine or a dish first.",
            "EXPLAINED",
          );
        const item = intent.index ? options[intent.index - 1] : (focused ?? options[0]);
        if (item)
          return reply(
            (!intent.index && !focused && options.length > 1 ? "My first suggestion · " : "") + describe(item),
            "EXPLAINED",
          );
        if (intent.index)
          return reply(
            "That number isn’t on the current page. Try a number from the latest results.",
            "CLARIFY",
          );
        const current = await cart();
        if (current.items.length)
          return reply(
            "Your cart contains " +
              current.items.map((d) => d.quantity + " × " + d.name).join(", ") +
              " for ₹" +
              current.payable +
              ". Ask me about a dish by name for its menu details.",
            "EXPLAINED",
          );
        if (this.lastOrder) {
          const last = await call("track_order", { orderId: this.lastOrder });
          emit({ type: "order", order: last });
          return reply(
            "The order from " +
              last.restaurant.name +
              " is " +
              last.status.toLowerCase().replaceAll("_", " ") +
              ". It contained " +
              last.items.map((d) => d.quantity + " × " + d.name).join(", ") +
              " for ₹" +
              last.payable +
              ".",
            "EXPLAINED",
          );
        }
        return reply(
          "Do you mean a dish, your cart or an order? Tell me the dish name or ask for ‘spicy food under ₹300’.",
          "CLARIFY",
        );
      }
      case "why": {
        if (!context) return ask("Search first so I can explain the result.");
        this.decision = context;
        const { counts } = context.receipt;
        const pick = this.list?.items[0];
        const ranking = { fastestDelivery: "delivery time", lowestPrice: "price", highestRating: "rating" };
        return reply(
          counts.time +
            " of " +
            counts.city +
            " city dishes met every filter. " +
            (pick
              ? "I ranked by " +
                ranking[this.list!.filters.sortBy ?? "fastestDelivery"] +
                ". " +
                pick.name +
                " costs ₹" +
                pick.totalPrice +
                " and takes about " +
                pick.etaMinutes +
                " minutes."
              : "See the decision receipt for where the options ran out."),
          "EXPLAINED",
        );
      }
      case "adjust":
      case "whatIf": {
        if (!context || (intent.kind === "adjust" && context.receipt.revision !== intent.revision)) {
          return ask("Please run a fresh search before changing a limit.");
        }
        const { receipt, filters } = context;
        const option = intent.kind === "adjust" ? receipt.tradeoffs[intent.index] : undefined;
        if (intent.kind === "adjust" && !option) return ask("Which search should I change?");
        const extra =
          option?.extraRupees ?? (intent.kind === "whatIf" && intent.field === "money" ? intent.amount : 0);
        const later =
          option?.extraMinutes ?? (intent.kind === "whatIf" && intent.field === "time" ? intent.amount : 0);
        if ((extra && !receipt.canRaise) || (later && receipt.minutes === undefined)) {
          this.decision = context;
          return reply(extra ? "Your profile budget is already the limit." : "This search has no time limit.");
        }
        const updated = { ...filters, page: 1 };
        if (extra) {
          delete updated.priceBelow;
          updated.maxPrice = Math.min(this.profile.budget, receipt.cap + extra);
        }
        if (later) updated.maxEtaMinutes = receipt.minutes! + later;
        return discover(updated);
      }
      case "savings": {
        this.list = undefined;
        const { savings, ...current } = await call("view_cart", { suggestSavings: true });
        emit({ type: "cart", cart: current });
        if (!savings)
          return reply(
            !current.items.length
              ? "Add an item first."
              : !current.safety.allowed
                ? (current.safety.message ?? "Check your cart first.")
                : "No cheaper matching listings with the same spice and dietary labels would keep your delivery on time.",
          );
        const { key, ...details } = savings;
        const revision = randomUUID();
        this.offer = { revision, key };
        return emit({
          type: "reply",
          code: "SAVINGS",
          text:
            "You could save ₹" +
            (savings.before - savings.after) +
            " at " +
            current.restaurant!.name +
            ". Your cart is unchanged.",
          offer: { ...details, revision, version: current.cartVersion },
        });
      }
      case "applySavings": {
        if (!offer || offer.revision !== intent.revision)
          return reply("Check for fresh savings first.", "CART_CHANGED");
        const updated = await call("add_to_cart", {
          operation: "applySavings",
          savingsKey: offer.key,
          proposedAdd: offer.proposedAdd,
        });
        emit({ type: "cart", cart: updated });
        return reply(
          "Savings applied. Total ₹" + updated.payable + ". Review your updated cart before checkout.",
          "UPDATED",
        );
      }
      case "decline":
        this.list = undefined;
        return reply("Theek hai. Nothing placed. Your cart is unchanged.", "DECLINED");
      case "ask":
        this.portionSearch = intent.portionSearch;
        this.list = undefined;
        return ask(intent.question);
      case "review":
        return this.checkout.preview(call, emit);
      case "view":
        await cart();
        return reply("Your cart is up to date.");
      case "clear":
        return mutate({ operation: "clear" });
      case "track":
      case "cancel": {
        const orderId = "orderId" in intent ? intent.orderId : this.lastOrder;
        if (!orderId) return ask("Which order would you like to check?");
        const order = await call(intent.kind === "track" ? "track_order" : "cancel_order", { orderId });
        this.lastOrder = orderId;
        this.list = undefined;
        emit({ type: "order", order });
        return;
      }
      case "alternatives":
        if (!alternative) return ask("Which dish or cuisine should I look for?");
        return discover(alternative);
      case "search": {
        const raw=input.kind==="message"?input.text:"";
        const prefs=preference(raw);
        const mood=prefs.mood??intent.pick;
        if(mood){
          const prior=this.list;
          const fresh={...intent.filters};
          const explicit=prefs.target;
          if(explicit)fresh.dishName=explicit;else delete fresh.dishName;
          if(fresh.sortBy==="fastestDelivery"&&!/fastest|quickest|soonest/i.test(raw)) fresh.sortBy="highestRating";
          const reuse=prefs.personal&&!prior?.replace&&prior?.items.length&&!explicit&&fresh.quantity===1&&
            ![fresh.maxPrice,fresh.priceBelow,fresh.cuisine,fresh.restaurantName,fresh.diet,fresh.maxEtaMinutes,fresh.minSpiceLevel,fresh.maxSpiceLevel,fresh.excludeAllergens].some(v=>v!==undefined);
          this.avoid=[...new Set([...this.avoid.filter(a=>!explicit.includes(a)),...prefs.skip])].slice(-12);
          const excluded=this.avoid.length?"Skipping "+this.avoid.join(", ")+". ":"";
          this.list=undefined;
          const result=reuse?decide(prior.items,"balanced",this.avoid,10):
             await pickFromMenu(fresh,await cart(),call,mood,this.avoid);
          if(!result)return reply(excluded+"I couldn't find a pick within the current limits. You can change the mood or skipped dishes in Pick for me.","NO_MATCH");
          const {winner,reason,trade}=result;
          const intro=mood==="comfort"?"Sorry it’s been a rough day. ":mood==="filling"?"For a hearty meal, ":"";
          const revision=randomUUID();

          const pickReason=reuse&&prior.pickReason?prior.pickReason:[reason,trade].filter(Boolean).join(" ");
          this.list={revision,filters:reuse?prior.filters:fresh,items:[winner],pickReason};
          reply(excluded+intro+"I’d pick "+winner.name+" at "+winner.restaurant+" for ₹"+winner.totalPrice+
            " · "+winner.etaMinutes+" min · "+winner.rating+"/5. "+pickReason,"PICK");
          emit({type:"choices",revision,items:[winner],swap:false,skipped:[...this.avoid]});
          return;
        }
        this.avoid=[];
        const filters = refine(this.list,intent.filters,raw,intent.context);
        if ((filters.minSpiceLevel ?? 0) > (filters.maxSpiceLevel ?? 5))
          return ask("Should I search for mild or spicy options?");
        if (requested && filters.quantity === 1) filters.quantity = requested;
        return discover(filters);
      }
      case "more": {
        const list = this.list;
        if (
          !list?.next ||
          ("revision" in intent && list.revision !== intent.revision) ||
          (!list.next.remaining.length && list.filters.page >= list.next.pages)
        )
          return ask("Which new dish should I find?");
        return discover(list.filters, list);
      }
      case "menu":
      case "select": {
        const index = "index" in intent ? intent.index : undefined;
        if (question && input.kind === "message" && index) {
          const current = await cart();
          if (question.version !== current.cartVersion)
            return ask("Your cart changed. Which item should I edit now?");
          return edit({ ...question.change, index }, current);
        }
        const list = this.list;
        if (!list || ("revision" in intent && intent.revision !== list.revision)) {
          return ask("Which dish should I search for first?");
        }
        const item = list.items[(index ?? (list.items.length === 1 ? 1 : 0)) - 1];
        const showMenu = intent.kind === "menu" || (choosingMenu && input.kind === "message");
        if (!item) {
          this.choosingMenu = showMenu;
          return ask("Which option number should I use?");
        }
        if (showMenu) {
          emit({ type: "menu", menu: await call("get_menu", { restaurantId: item.restaurantId, limit: 25 }) });
          return;
        }
        if (list.replace) {
          const current = await cart();
          if (current.cartVersion !== list.replace.version || current.restaurant?.id !== item.restaurantId) {
            this.list = undefined;
            return reply("Your cart changed. Please request a fresh swap.", "CART_CHANGED");
          }
          return mutate({ operation: "replace", dishId: list.replace.dishId, replacementDishId: item.id });
        }
        const proposedAdd = { dishId: item.id, quantity: item.quantity, constraints: limits(list.filters) };
        try {
          await mutate(proposedAdd);
          this.focus = item;
          return;
        } catch (error) {
          if (!(error instanceof Rejection && error.code === "BUDGET_EXCEEDED" && error.suggestion))
            throw error;
          this.list = undefined;
          const {
            savings: { key, ...details },
            version,
          } = error.suggestion;
          const revision = randomUUID();
          this.offer = { revision, key, proposedAdd };
          return emit({
            type: "reply",
            code: error.code,
            text:
              "Adding " +
              item.quantity +
              " × " +
              item.name +
              " at " +
              item.restaurant +
              " would exceed your limit. Your cart is unchanged. Add it with these savings instead?",
            offer: { ...details, revision, version, includesAddition: true },
          });
        }
      }
      case "remove":
      case "set":
      case "swap":
        return edit(intent, await cart());
    }

    async function edit(change: Edit | Extract<Action, { kind: "set" | "remove" | "swap" }>, current: Cart) {
      const lines = current.items;
      if (!lines.length) {
        state.list = undefined;
        if (change.kind === "set") state.requestedQuantity = change.quantity;
        return ask("Your cart is empty. Which dish should I find?");
      }
      if ("name" in change && change.name && !change.index) {
        const term = change.name.toLowerCase();
        const matches = lines.filter(l => l.name.toLowerCase().includes(term));
        if (matches.length !== 1) {
          state.question = { change, version: current.cartVersion };
          return ask("Which cart item number should I replace?");
        }
        change = { ...change, index: lines.indexOf(matches[0]!) + 1 };
      }
      const line = "dishId" in change ? lines.find(l => l.dishId === change.dishId)
        : lines[(change.index ?? (lines.length === 1 ? 1 : 0)) - 1];
      if (!line) {
        if (!("dishId" in change)) state.question = { change, version: current.cartVersion };
        return ask("Which cart item number do you mean?");
      }
      if (change.kind === "remove") return mutate({ operation: "remove", dishId: line.dishId });
      if (change.kind === "set") return mutate({ operation: "set", dishId: line.dishId, quantity: change.quantity });

      state.list = undefined;
      const venue = current.restaurant!;
      const menu = await call("get_menu", { restaurantId: venue.id, limit: 25 });
      const original = menu.dishes.find(d => d.id === line.dishId);
      if (!original || !menu.restaurant.is_open) return reply("No swap is available right now.", "NO_MATCH");
      const active = current.constraints;
      const filters: Filters = {
        restaurantName: venue.name, quantity: line.quantity, page: 1, limit: 5, dishLimit: 25,
        sortBy: "lowestPrice", diet: active.diet, excludeAllergens: active.allergens,
        maxPrice: Math.max(0, current.budget - current.payable + line.lineTotal),
        minSpiceLevel: active.minSpiceLevel, maxSpiceLevel: active.maxSpiceLevel, maxEtaMinutes: active.maxEtaMinutes,
      };
      const items = (await search(filters, call, venue.id)).filter(d =>
        change.mode === "cheaper" ? d.price < original.price : d.spice_level < original.spice_level).slice(0, 4);
      if (!items.length) return reply("No suitable swap at this restaurant. Your cart hasn't changed.", "NO_MATCH");
      state.list = { items, filters, revision: randomUUID(), replace: { dishId: line.dishId, version: current.cartVersion } };
      emit({ type: "choices", revision: state.list.revision, items, swap: true, info: {
        restaurants: 1, sort: "lowestPrice", priceLimit: filters.maxPrice!, more: false,
        minSpice: filters.minSpiceLevel, maxSpice: filters.maxSpiceLevel, maxEta: filters.maxEtaMinutes,
      } });
      reply("Choose a replacement for " + line.name + ". Your cart hasn't changed yet.", "SWAPS");
    }
  }
}

// A filter-only follow-up narrows the visible search. Named dishes start a new search.
function refine(list: List | undefined, next: Filters, text: string, context?:"search"|"refine"): Filters {
  if (!list || list.replace || (context!=="refine"&&!refinesSearch(next,text))) return next;
  const previous = list.filters;
  const { allergens, ...active } = tighten(limits(previous), limits(next));
  return {
    ...previous, ...active, page: 1, excludeAllergens: allergens,
    ...(next.dishName?{dishName:next.dishName}:{}), ...(next.cuisine?{cuisine:next.cuisine}:{}),
    sortBy: next.sortBy === "fastestDelivery" && !/fastest|faster|quick|soon|jaldi/i.test(text) ? previous.sortBy : next.sortBy,
    quantity: next.quantity === 1 ? previous.quantity : next.quantity,
  };
}

async function search(filters: Filters, call: Call, venueId?: string): Promise<Choice[]> {
  const found = await call("search_restaurants", filters);
  return found.restaurants.filter(r => !venueId || r.id === venueId).flatMap(r =>
    r.dishes.slice(0, venueId ? 25 : 2).map(dish => ({
      ...dish, restaurant: r.name, restaurantId: r.id, quantity: filters.quantity,
    })));
}
