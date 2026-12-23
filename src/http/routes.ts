import { Router } from "express";
import type { MenuRepository } from "../repository.js";
import { controllers } from "./controllers.js";

export function routes(repository: MenuRepository) {
  const router = Router();
  const api = controllers(repository);
  router.get("/health", api.health);
  router.get("/health/ready", api.ready);
  router.get("/api/restaurants", api.list);
  router.get("/api/restaurants/:restaurantId", api.details);
  router.get("/api/restaurants/:restaurantId/menu", api.menu);
  router.post("/api/search", api.search);
  return router;
}
