import { Router } from "express";
import type { MenuRepository } from "../repository.js";
import { controllers } from "./controllers.js";
import { authenticate } from "../auth/http.js";
import type { AuthService } from "../auth/service.js";
import { HttpError } from "./middleware.js";

export function routes(repository: MenuRepository, auth?: AuthService | null) {
  const router = Router();
  const api = controllers(repository);
  router.get("/health", api.health);
  router.get("/health/ready", api.ready);
  router.get("/api/restaurants", api.list);
  router.get("/api/restaurants/:restaurantId", api.details);
  router.get("/api/restaurants/:restaurantId/menu", api.menu);
  if (auth) router.post("/api/search", authenticate(auth, "optional"));
  if (auth === null) {
    // The offline JSON server has no account store. Never downgrade an authenticated search.
    router.use(["/api/auth", "/api/eval", "/api/profile", "/api/search", "/api/cart", "/api/orders", "/api/chat"], (req, _res, next) => {
      if (req.baseUrl === "/api/search" && !req.headers.authorization && !req.headers.cookie) return next();
      throw new HttpError(503, "AUTH_UNAVAILABLE", "Account storage is unavailable");
    });
  }
  router.post("/api/search", api.search);
  return router;
}
