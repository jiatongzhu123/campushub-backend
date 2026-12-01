import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { AuthService } from "../services/auth.service";
import HttpError = require("../errors/HttpError");
import securityEvents = require("./securityEvents");

function requireAuthentication(service: AuthService): RequestHandler {
  return (request: Request, response: Response, next: NextFunction): void => {
    response.set("Cache-Control", "no-store");
    const authorization: string[] | undefined = request.headersDistinct.authorization;
    const [scheme, token, extra] = authorization?.[0]?.split(" ") ?? [];
    const userId: string | null =
      authorization?.length === 1 && scheme?.toLowerCase() === "bearer" &&
        token && token.length <= 2048 && extra === undefined
        ? service.verifyToken(token)
        : null;
    if (userId === null) {
      response.set("WWW-Authenticate", "Bearer");
      securityEvents.record("authentication_rejected", response);
      throw new HttpError(401, "UNAUTHENTICATED", "Sign in to access reservations.");
    }
    response.locals.authenticatedUserId = userId;
    next();
  };
}

function authenticatedUser(response: Response): string {
  const userId: unknown = response.locals.authenticatedUserId;
  if (typeof userId !== "string") {
    throw new Error("Reservation controller invoked without authentication.");
  }
  return userId;
}

function requireOwner(requestedUser: string, response: Response): string {
  const userId: string = authenticatedUser(response);
  if (requestedUser !== userId) {
    securityEvents.record("authorization_rejected", response);
    throw new HttpError(403, "FORBIDDEN", "This request is outside your account.");
  }
  return userId;
}

function limitLoginAttempts(): RequestHandler {
  const windowMs: number = 60_000;
  const attemptsByAddress = new Map<string, number>();
  let windowEnd: number = 0;
  let totalAttempts: number = 0;
  return (request: Request, response: Response, next: NextFunction): void => {
    const now: number = Date.now();
    if (now >= windowEnd) {
      windowEnd = now + windowMs;
      totalAttempts = 0;
      attemptsByAddress.clear();
    }
    const address: string = request.socket.remoteAddress ?? "unknown";
    const attempts: number = attemptsByAddress.get(address) ?? 0;
    if (attempts >= 10 || totalAttempts >= 100) {
      response.set("Retry-After", String(Math.ceil((windowEnd - now) / 1000)));
      securityEvents.record("login_limited", response);
      throw new HttpError(429, "TOO_MANY_REQUESTS", "Too many sign-in attempts. Try again later.");
    }
    attemptsByAddress.set(address, attempts + 1);
    totalAttempts++;
    next();
  };
}

export = { requireAuthentication, authenticatedUser, requireOwner, limitLoginAttempts };
