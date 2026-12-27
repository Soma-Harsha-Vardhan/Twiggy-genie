import { voiceRoutes, type Transcribe } from "./voice.js";
import { diningRoutes } from "./dining.js";
import type { PrismaClient } from "./generated/prisma/client.js";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { handleError, notFound, requestLogger } from "./http/middleware.js";
import { routes } from "./http/routes.js";
import type { AuthService } from "./auth/service.js";
import { accountRoutes } from "./auth/http.js";
import { commerceRoutes } from "./commerce/http.js";
import type { CommerceService } from "./commerce/service.js";
import type { MenuRepository } from "./repository.js";
import { mountMcp } from "./mcp/transport.js";
import { chatRoutes } from "./chat/http.js";
import type { Router } from "./chat/router.js";
import { resolve } from "node:path";

interface AppOptions {
  voice?: Transcribe | undefined;
  labDb?: PrismaClient | undefined;
  planner?: Router;
  commerce?: CommerceService;
  auth?: AuthService | null;
  corsOrigins?: string[];
  log?: (line: string) => void;
}

export function createApp(repository: MenuRepository, options: AppOptions = {}) {
  const app = express();
  app.disable("x-powered-by");
  app.set("json escape", true);
  app.use(helmet());
  app.use(requestLogger(options.log ?? console.log));
  const origins = options.corsOrigins ?? [];
  mountMcp(app, repository, origins, options.auth, options.commerce);
  app.use(cors({
    origin: origins, credentials: true, methods: ["GET", "POST", "PATCH", "DELETE"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Genie-CSRF"],
  }));
  app.use(express.json({ limit: "32kb", inflate: false }));
  app.use(routes(repository, options.auth));
  if (options.auth) app.use("/api", accountRoutes(options.auth, origins));
  if (options.auth && options.commerce) {
    app.use("/api/voice", voiceRoutes(options.auth, origins, options.voice));
    app.use("/api/dining", diningRoutes(repository, options.auth, options.commerce, origins, options.labDb));
    app.use("/api", commerceRoutes(options.auth, options.commerce, origins));
    app.use("/api/chat", chatRoutes(options.auth, origins, options.planner));
  }
  app.use(express.static(resolve(import.meta.dirname, "../dist/web")));
  app.use(notFound);
  app.use(handleError);
  return app;
}
