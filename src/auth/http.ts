import { Router, type Request, type RequestHandler, type Response } from "express";
import { z } from "zod";
import { HttpError } from "../http/middleware.js";
import { evaluationSchema, loginSchema, registrationSchema, updateSchema } from "./profile.js";
import type { AuthService, Identity } from "./service.js";

export function currentIdentity(res: Response): Identity | undefined {
  return res.locals.identity;
}

export function requireIdentity(res: Response) {
  const identity = currentIdentity(res);
  if (!identity) throw new HttpError(401, "UNAUTHORIZED", "Authentication required");
  return identity;
}

function cookieName(auth: AuthService) {
  return auth.config.secureCookies ? "__Host-genie_session" : "genie_session";
}

// An explicit Authorization header takes precedence, even when invalid.
function credential(req: Request, auth: AuthService) {
  const header = req.get("authorization");
  if (header !== undefined) {
    const token = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(header)?.[1];
    const single = req.headersDistinct.authorization?.length === 1;
    return { raw: single && token ? token : "", transport: "bearer" as const };
  }
  const prefix = cookieName(auth) + "=";
  const cookies = req.headers.cookie?.split(";").map((part) => part.trim())
    .filter((part) => part.startsWith(prefix));
  if (!cookies?.length) return undefined;
  const raw = cookies.length === 1 ? cookies[0]!.slice(prefix.length) : "";
  return { raw, transport: "cookie" as const };
}

export function authenticate(auth: AuthService, mode: "required" | "optional" | "bearer" = "required"): RequestHandler {
  return async (req, res, next) => {
    const input = credential(req, auth);
    if (!input && mode === "optional") return next();
    const identity = input && (mode !== "bearer" || input.transport === "bearer")
      && await auth.authenticate(input.raw, mode === "bearer" ? "mcp" : input.transport);
    if (!identity) {
      if (mode === "bearer") res.set("WWW-Authenticate", 'Bearer realm="twiggy-genie"');
      throw new HttpError(401, "UNAUTHORIZED", "Authentication required");
    }
    res.locals.identity = identity;
    res.set("Cache-Control", "no-store");
    next();
  };
}

// Per-process fixed windows. Reset the whole map so inactive IPs do not accumulate.
export function rateLimit(maximum: number): RequestHandler {
  const attempts = new Map<string, number>();
  let reset = Date.now() + 60_000;
  return (req, res, next) => {
    const now = Date.now();
    if (now >= reset) {
      attempts.clear();
      reset = now + 60_000;
    }
    const ip = req.ip ?? "unknown";
    const count = attempts.get(ip) ?? 0;
    if (count >= maximum || (!count && attempts.size >= 10_000)) {
      res.set("Retry-After", String(Math.ceil((reset - now) / 1000)));
      throw new HttpError(429, "TOO_MANY_REQUESTS", "Please retry later");
    }
    attempts.set(ip, count + 1);
    next();
  };
}

function ownProfile(user: Identity["user"]) {
  return { name: user.name, ...user.profile };
}

export function checkOrigin(origins: string[]): RequestHandler {
  return (req, _res, next) => {
    const origin = req.get("origin");
    const local = ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress ?? "");
    const sameLocalSite = local && ["localhost", "127.0.0.1"].some(host =>
      origin === `http://${host}:${req.socket.localPort}` && origin === "http://" + req.get("host"));
    if (origin !== undefined && !sameLocalSite && !origins.includes(origin)) {
      throw new HttpError(403, "FORBIDDEN", "Origin not allowed");
    }
    next();
  };
}

export const checkCsrf: RequestHandler = (req, res, next) => {
  const changesState = !["GET", "HEAD"].includes(req.method);
  if (changesState && requireIdentity(res).purpose === "session" && req.get("X-Genie-CSRF") !== "1") {
    throw new HttpError(403, "CSRF_REQUIRED", "Missing browser request header");
  }
  next();
};

export function accountRoutes(auth: AuthService, origins: string[]) {
  const router = Router();
  const session = authenticate(auth);
  const passwordLimit = rateLimit(30);
  const cookie = { httpOnly: true, secure: auth.config.secureCookies, sameSite: "strict", path: "/" } as const;
  const empty = z.strictObject({});

  router.use((req, res, next) => {
    if (!/^\/(auth|eval|profile)(\/|$)/i.test(req.path)) return next("router");
    res.set("Cache-Control", "no-store");
    empty.parse(req.query);
    // Logout and personal token operations accept an empty POST (Content-Length: 0).
    const hasBody = req.headers["transfer-encoding"] || Number(req.headers["content-length"]) > 0;
    if (hasBody && !req.is("application/json")) {
      throw new HttpError(415, "UNSUPPORTED_MEDIA", "Use application/json");
    }
    next();
  });

  // The public evaluator never reads or creates a browser cookie.
  router.post("/eval/token", rateLimit(600), async (req, res) => {
    const profile = evaluationSchema.parse(req.body);
    res.json({ token: await auth.evaluate(profile) });
  });

  router.use(checkOrigin(origins));
  router.post("/auth/register", passwordLimit, async (req, res) => {
    const user = await auth.register(registrationSchema.parse(req.body));
    res.status(201).json({ data: user });
  });
  router.post("/auth/login", passwordLimit, async (req, res) => {
    const { email, password } = loginSchema.parse(req.body);
    const result = await auth.login(email, password);
    res.cookie(cookieName(auth), result.raw, { ...cookie, expires: result.expiresAt });
    res.json({ data: { user: result.user, expiresAt: result.expiresAt } });
  });

  router.use(session, checkCsrf);
  router.get("/auth/me", (_req, res) => {
    res.json({ data: requireIdentity(res).user });
  });
  router.post("/auth/logout", async (req, res) => {
    empty.parse(req.body ?? {});
    const identity = requireIdentity(res);
    await auth.logout(identity);
    if (identity.purpose === "session") res.clearCookie(cookieName(auth), cookie);
    res.status(204).end();
  });
  router.get("/profile", (_req, res) => {
    res.json({ data: ownProfile(requireIdentity(res).user) });
  });
  router.patch("/profile", async (req, res) => {
    const user = await auth.updateProfile(requireIdentity(res), updateSchema.parse(req.body));
    res.json({ data: ownProfile(user) });
  });
  router.post("/auth/mcp-tokens", rateLimit(10), async (req, res) => {
    empty.parse(req.body ?? {});
    res.status(201).json({ data: await auth.createPersonalToken(requireIdentity(res)) });
  });
  router.get("/auth/mcp-tokens", async (_req, res) => {
    res.json({ data: await auth.listPersonalTokens(requireIdentity(res)) });
  });
  router.delete("/auth/mcp-tokens/:tokenId", async (req, res) => {
    empty.parse(req.body ?? {});
    await auth.revokePersonalToken(requireIdentity(res), z.uuid().parse(req.params.tokenId));
    res.status(204).end();
  });
  return router;
}
