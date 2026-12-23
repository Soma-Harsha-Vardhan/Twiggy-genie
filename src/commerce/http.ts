import { Router } from "express";
import { z } from "zod";
import { authenticate, checkCsrf, checkOrigin, requireIdentity } from "../auth/http.js";
import type { AuthService } from "../auth/service.js";
import { HttpError } from "../http/middleware.js";
import { constraints, dishId } from "./rules.js";
import type { CommerceService } from "./service.js";

const empty = z.strictObject({});
const preview = z.strictObject({ constraints: constraints.optional() });
const quantity = preview.extend({ quantity: z.number() });
const add = quantity.extend({ dishId, quantity: z.number().default(1) });
const replace = add.extend({ replacementDishId: dishId, quantity: z.number().optional() });
const place = z.strictObject({ confirmationId: z.string().optional() });
const number = z.string().regex(/^\d+$/).transform(Number);
const paging = z.strictObject({
  page: number.pipe(z.int().min(1).max(1_000_000)).default(1),
  limit: number.pipe(z.int().min(1).max(50)).default(20),
});

export function commerceRoutes(auth: AuthService, service: CommerceService, origins: string[]) {
  const router = Router();
  router.use(["/cart", "/orders"], checkOrigin(origins), authenticate(auth), checkCsrf, (req, _res, next) => {
    if (req.is("application/json") === false && (Number(req.headers["content-length"]) > 0 || req.headers["transfer-encoding"])) {
      throw new HttpError(415, "UNSUPPORTED_MEDIA", "Use application/json");
    }
    const history = req.method === "GET" && req.baseUrl.toLowerCase().endsWith("/orders") && req.path === "/";
    if (!history) {
      empty.parse(req.query);
    }
    if (["GET", "HEAD", "DELETE"].includes(req.method)) empty.parse(req.body ?? {});
    next();
  });
  router.get("/cart", async (_req, res) => {
    res.json({ data: await service.cart(requireIdentity(res), { kind: "view" }) });
  });
  router.post("/cart/items", async (req, res) => {
    res.json({ data: await service.cart(requireIdentity(res), { kind: "add", ...add.parse(req.body) }) });
  });
  router.patch("/cart/items/:dishId", async (req, res) => {
    res.json({ data: await service.cart(requireIdentity(res), {
      kind: "set", dishId: dishId.parse(req.params.dishId), ...quantity.parse(req.body),
    }) });
  });
  router.post("/cart/replace", async (req, res) => {
    res.json({ data: await service.cart(requireIdentity(res), { kind: "replace", ...replace.parse(req.body) }) });
  });
  router.delete("/cart/items/:dishId", async (req, res) => {
    res.json({ data: await service.cart(requireIdentity(res), { kind: "remove", dishId: dishId.parse(req.params.dishId) }) });
  });
  router.delete("/cart", async (_req, res) => {
    res.json({ data: await service.cart(requireIdentity(res), { kind: "clear" }) });
  });
  router.post("/orders/preview", async (req, res) => {
    res.json({ data: await service.preview(requireIdentity(res), preview.parse(req.body ?? {}).constraints) });
  });
  router.post("/orders/place", async (req, res) => {
    const { confirmationId } = place.parse(req.body ?? {});
    if (!confirmationId) throw new HttpError(400, "CONFIRMATION_REQUIRED", "Preview and confirm the order first.");
    const result = await service.place(requireIdentity(res), confirmationId);
    res.status("code" in result ? 202 : 201).json({ data: result });
  });
  router.get("/orders", async (req, res) => {
    res.json(await service.orders(requireIdentity(res), paging.parse(req.query)));
  });
  router.get(["/orders/:orderId", "/orders/:orderId/track"], async (req, res) => {
    res.json(await service.orders(requireIdentity(res), { id: z.uuid().parse(req.params.orderId), cancel: false }));
  });
  router.post("/orders/:orderId/cancel", async (req, res) => {
    empty.parse(req.body ?? {});
    res.json(await service.orders(requireIdentity(res), { id: z.uuid().parse(req.params.orderId), cancel: true }));
  });
  return router;
}
