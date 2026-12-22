import { createApp } from "./app.js";
import { serverConfig } from "./config.js";
import { createJsonRepository } from "./repository.js";

function start() {
  const { port, corsOrigins } = serverConfig();
  const repository = createJsonRepository();
  const app = createApp(repository, { corsOrigins });
  const server = app.listen(port, () => console.log(`Twiggy Genie listening on port ${port}`));
  server.on("error", () => {
    console.error("Unable to start HTTP server. Check PORT and whether it is in use.");
    process.exitCode = 1;
  });

  let closing = false;
  function shutdown() {
    if (closing) return;
    closing = true;
    console.log("Stopping HTTP server");
    const deadline = setTimeout(() => server.closeAllConnections(), 10_000);
    deadline.unref();
    server.close(() => clearTimeout(deadline));
  }
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

try {
  start();
} catch {
  console.error("Startup failed. Check PORT, CORS_ORIGINS and DATASET_DIR, then validate the menu files.");
  process.exitCode = 1;
}
