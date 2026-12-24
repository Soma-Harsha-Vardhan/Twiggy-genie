import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import cors from "cors";
import express, { type Express } from "express";
import { authenticate, checkOrigin, requireIdentity } from "../auth/http.js";
import type { AuthService } from "../auth/service.js";
import type { CommerceService } from "../commerce/service.js";
import { HttpError } from "../http/middleware.js";
import type { MenuRepository } from "../repository.js";
import { createToolServer } from "./tools.js";

export function mountMcp(app: Express, repo: MenuRepository, origins: string[],
  auth?: AuthService | null, commerce?: CommerceService) {
  // The SDK reads and validates the JSON-RPC body before the REST JSON parser.
  app.all("/mcp", checkOrigin(origins), cors({
    origin: origins, methods: ["POST"], allowedHeaders: ["Authorization", "Content-Type", "MCP-Protocol-Version"],
  }));
  if (!auth || !commerce) {
    app.all("/mcp", () => { throw new HttpError(503, "AUTH_UNAVAILABLE", "Account storage is unavailable"); });
    return;
  }
  app.all("/mcp", authenticate(auth, "bearer"), express.raw({ limit: "32kb", type: "*/*", inflate: false }), async (req, res) => {
    if (req.method !== "POST") {
      res.set("Allow", "POST, OPTIONS").status(405).end();
      return;
    }
    // The v1 SDK accepts legacy batches. Newer protocol revisions require one message per POST.
    const version = req.get("MCP-Protocol-Version");
    if (version && version >= "2025-06-18" && Buffer.isBuffer(req.body)
      && req.body.toString("utf8").trimStart().startsWith("[")) {
      throw new HttpError(400, "INVALID_REQUEST", "Send one MCP message per POST.");
    }
    // No session ID or shared identity. Every POST owns both objects until its response closes.
    const server = createToolServer(repo, commerce, requireIdentity(res));
    const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
    res.once("close", () => { void server.close().catch(() => {}); });
    await server.connect(transport);
    // Pass only protocol headers. Express owns HTTP framing and authentication.
    const headers = new Headers();
    for (const name of ["accept", "content-type", "mcp-protocol-version", "mcp-session-id", "last-event-id"]) {
      const value = req.get(name);
      if (value !== undefined) headers.set(name, value);
    }
    const response = await transport.handleRequest(new Request("http://localhost/mcp", {
      method: "POST", headers, body: req.body,
    }));
    const contentType = response.headers.get("content-type");
    if (contentType) res.set("Content-Type", contentType);
    res.status(response.status);
    if (response.body) res.write(Buffer.from(await response.arrayBuffer()));
    res.end();
  });
}
