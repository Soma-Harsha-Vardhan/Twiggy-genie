import type { ErrorRequestHandler, RequestHandler } from "express";
import { z } from "zod";
import { InvalidQuantityError } from "../services/pricing.js";

export class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string,
    readonly details?: object, readonly action?: string) {
    super(message);
  }
}

export function requestLogger(log: (line: string) => void): RequestHandler {
  return (req, res, next) => {
    const started = Date.now();
    res.on("finish", () => {
      // Never log raw paths, queries, bodies, cookies or headers.
      const route = req.route?.path ?? "unmatched";
      log(`${req.method} ${route} ${res.statusCode} ${Date.now() - started}ms`);
    });
    next();
  };
}

export const notFound: RequestHandler = (_req, _res, next) => {
  next(new HttpError(404, "NOT_FOUND", "Route not found"));
};

export const handleError: ErrorRequestHandler = (error: unknown, _req, res, next) => {
  if (res.headersSent) return next(error);

  if (error instanceof z.ZodError) {
    // Field paths and issue codes are enough to debug a request without echoing input.
    const issues = error.issues.slice(0, 10).map(({ path, code }) => ({ path, code }));
    res.status(400).json({ error: { code: "INVALID_REQUEST", message: "Invalid request", issues } });
    return;
  }

  let failure = new HttpError(500, "INTERNAL_ERROR", "Internal server error");
  if (error instanceof HttpError) {
    failure = error;
  } else if (error instanceof InvalidQuantityError) {
    failure = new HttpError(400, "INVALID_QUANTITY", "Invalid quantity for this menu");
  } else if (error instanceof URIError) {
    failure = new HttpError(400, "INVALID_URI", "Malformed request path");
  } else if (error instanceof Error && "status" in error) {
    // Express's JSON parser includes the raw request in some errors. Never return it.
    if (error.status === 400) failure = new HttpError(400, "INVALID_BODY", "Invalid JSON request");
    if (error.status === 413) failure = new HttpError(413, "BODY_TOO_LARGE", "Request body too large");
    if (error.status === 415) failure = new HttpError(415, "UNSUPPORTED_MEDIA", "Unsupported encoding");
  }
  const { code, message, details, action } = failure;
  res.status(failure.status).json({ error: { code, message, details, action } });
};
