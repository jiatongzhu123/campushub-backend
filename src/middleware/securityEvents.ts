import type { NextFunction, Request, RequestHandler, Response } from "express";
import crypto = require("node:crypto");

type SecurityEvent =
  | "login_accepted" | "login_rejected" | "login_limited"
  | "authentication_rejected" | "authorization_rejected"
  | "reservation_created" | "reservation_cancelled" | "request_failed";

const correlateRequest: RequestHandler = (_request: Request, response: Response, next: NextFunction): void => {
  const requestId: string = crypto.randomUUID();
  response.locals.requestId = requestId;
  response.set("X-Request-Id", requestId);
  next();
};

function record(event: SecurityEvent, response: Response): void {
  const requestId: unknown = response.locals.requestId;
  console.info(JSON.stringify({
    event,
    ...(typeof requestId === "string" ? { requestId } : {}),
  }));
}

export = { correlateRequest, record };
