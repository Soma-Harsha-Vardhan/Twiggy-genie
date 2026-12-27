import { voiceProvider } from "./voice.js";
import { createApp } from "./app.js";
import { serverConfig } from "./config.js";
import { createJsonRepository } from "./repository.js";
import { createDatabase } from "./db/client.js";
import { createPostgresRepository } from "./db/repository.js";
import { AuthService } from "./auth/service.js";
import { CommerceService } from "./commerce/service.js";
import { Router, quotas } from "./chat/router.js";
import { adapters } from "./chat/providers.js";

function start() {
  const { port, corsOrigins, dataSource } = serverConfig();
  const db = dataSource === "postgres" ? createDatabase() : undefined;
  const repository = db ? createPostgresRepository(db) : createJsonRepository();
  const accounts = db ? { auth: new AuthService(db), commerce: new CommerceService(db) } : { auth: null };
  // Tests and evaluators construct the app independently and never inherit live adapters.
  const planner = new Router(adapters(process.env), quotas(process.env), Date.now, 3500, process.env.LLM_ENABLED === "true");
  const app = createApp(repository, { corsOrigins, planner, voice: voiceProvider(process.env), labDb: db, ...accounts });
  async function disconnect() {
    try {
      await db?.$disconnect();
    } catch {
      console.error("Database shutdown failed.");
      process.exitCode = 1;
    }
  }
  const server = app.listen(port, () => console.log(`Twiggy Genie listening on port ${port}`));
  server.on("error", () => {
    void disconnect();
    console.error("Unable to start HTTP server. Check PORT and whether it is in use.");
    process.exitCode = 1;
  });

  let closing = false;
  function shutdown() {
    if (closing) return;
    closing = true;
    console.log("Stopping HTTP server");
    if (planner.enabled) {
      const { fallbacks, gemini, groq } = planner.stats;
      for (const [vendor, stats] of Object.entries({ gemini, groq })) {
        const { attempts, timeouts, duration, reportedTokens, unknownUsage } = stats;
        console.log({ vendor, attempts, timeouts, duration, reportedTokens, unknownUsage });
      }
      console.log({ fallbacks });
    }
    const deadline = setTimeout(() => server.closeAllConnections(), 10_000);
    deadline.unref();
    server.close(() => {
      clearTimeout(deadline);
      void disconnect();
    });
  }
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

try {
  start();
} catch {
  console.error("Startup failed. Check the server configuration and selected data source.");
  process.exitCode = 1;
}
