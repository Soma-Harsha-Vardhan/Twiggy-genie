import cors from "cors";
import express from "express";
import helmet from "helmet";
import { handleError, notFound, requestLogger } from "./http/middleware.js";
import { routes } from "./http/routes.js";
import type { MenuRepository } from "./repository.js";

interface AppOptions {
  corsOrigins?: string[];
  log?: (line: string) => void;
}

export function createApp(repository: MenuRepository, options: AppOptions = {}) {
  const app = express();
  app.disable("x-powered-by");
  app.set("json escape", true);
  app.use(helmet());
  app.use(requestLogger(options.log ?? console.log));
  app.use(cors({ origin: options.corsOrigins ?? [], methods: ["GET", "POST"] }));
  app.use(express.json({ limit: "32kb", inflate: false }));
  app.use(routes(repository));
  app.use(notFound);
  app.use(handleError);
  return app;
}
