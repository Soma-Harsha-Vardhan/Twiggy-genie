import type { Decision } from "../services/decisions.js";
import { z } from "zod";
import * as s from "../mcp/schemas.js";
import { dishId } from "../commerce/rules.js";
import type { Planning } from "./router.js";

export const outputs = {
  search_restaurants: s.searchOutput, get_menu: s.menuOutput, add_to_cart: s.cartOutput,
  view_cart: s.cartOutput, preview_order: s.previewOutput, place_order: s.placeOutput,
  track_order: s.orderOutput, cancel_order: s.orderOutput,
};
export type Tool = keyof typeof outputs;
export type Output<T extends Tool> = z.infer<(typeof outputs)[T]>;
export type Cart = Output<"view_cart">;
export type Order = Output<"track_order">;
type Restaurant = Output<"search_restaurants">["restaurants"][number];
export type Choice = Restaurant["dishes"][number] & {
  restaurant: string; restaurantId: string; quantity: number;
};
export type MatchInfo = {
  restaurants: number; priceLimit: number; sort: "fastestDelivery" | "lowestPrice" | "highestRating";
  minSpice?: number | undefined; maxSpice?: number | undefined; maxEta?: number | undefined;
  more: boolean;
};
export type Receipt = Decision & {
  revision: string; cap: number; minutes?: number | undefined; quantity: number; canRaise: boolean;
};
export type Offer = Omit<NonNullable<Cart["savings"]>, "key"> & { revision: string; version: number; includesAddition?: boolean };
export type Review = {
  cart: Cart; revision: string; stage: 1 | 2; expiresAt: string; requiresSecondConfirmation: boolean;
};

const action = z.discriminatedUnion("kind", [
  z.strictObject({kind:z.literal("rerank"),revision:z.uuid(),sort:z.enum(["highestRating","lowestPrice","fastestDelivery"])}),
  z.strictObject({ kind: z.literal("savings") }),
  z.strictObject({ kind: z.literal("applySavings"), revision: z.uuid() }),
  z.strictObject({ kind: z.literal("adjust"), revision: z.uuid(), index: z.int().min(0).max(2) }),
  z.strictObject({ kind: z.literal("sync"), cartOnly: z.boolean().optional() }),
  z.strictObject({ kind: z.enum(["review", "clear", "decline"]) }),
  z.strictObject({ kind: z.literal("message"), text: z.string().trim().min(1).max(400), preferAI: z.boolean().optional(), mode:z.enum(["limited","question","local"]).optional() }),
  z.strictObject({ kind: z.enum(["select", "menu"]), revision: z.uuid(), index: z.int().min(1).max(6) }),
  z.strictObject({ kind: z.literal("more"), revision: z.uuid() }),
  z.strictObject({ kind: z.literal("set"), dishId, quantity: z.int().min(1).max(20) }),
  z.strictObject({ kind: z.literal("remove"), dishId }),
  z.strictObject({ kind: z.literal("swap"), dishId, mode: z.enum(["cheaper", "milder"]) }),
  z.strictObject({ kind: z.literal("approve"), revision: z.uuid(), stage: z.union([z.literal(1), z.literal(2)]),
    amount: z.int().positive() }),
  z.strictObject({ kind: z.enum(["track", "cancel", "watch"]), orderId: z.uuid() }),
]);
export const requestSchema = z.strictObject({ conversation: z.uuid(), action });
export type Action = z.infer<typeof action>;
export type Event =
  | { type: "start"; provider: "rules" | "router"; cost: 0 | null }
  | { type: "planning"; receipt: Planning }
  | { type: "tool"; phase: "start"; name: Tool; inputs: string }
  | { type: "tool"; phase: "finish"; name: Tool; duration: number; outcome: string; summary: string; inputs: string }
  | { type: "reply"; text: string; code: string; reason?: string; alternatives?: boolean; decision?: Receipt | undefined; offer?: Offer }
  | { type: "choices"; revision: string; items: Choice[]; skipped?:string[]; swap: boolean; info?: MatchInfo }
  | { type: "menu"; menu: Output<"get_menu"> }
  | { type: "cart"; cart: Cart }
  | { type: "review"; review: Review | null }
  | { type: "order"; order: Order; observedAt?: number }
  | { type: "done"; clearChoices?: boolean };
export type Emit = (event: Event) => void;
export type Call = <T extends Tool>(name: T, args: Record<string, unknown>) => Promise<Output<T>>;
