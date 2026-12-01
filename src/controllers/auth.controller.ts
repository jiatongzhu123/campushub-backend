import type { Request, RequestHandler, Response } from "express";
import authConfig = require("../config/auth");
import authService = require("../services/auth.service");
import type { AuthService } from "../services/auth.service";
import HttpError = require("../errors/HttpError");
import securityEvents = require("../middleware/securityEvents");

function login(service: AuthService): RequestHandler {
  return async (request: Request, response: Response): Promise<void> => {
    response.set("Cache-Control", "no-store");
    const body: unknown = request.body;
    if (typeof body !== "object" || body === null || !("userId" in body) ||
        !authConfig.isUserId(body.userId) || !("password" in body) ||
        !authService.isPasswordInput(body.password)) {
      throw new HttpError(400, "VALIDATION_ERROR", "A valid user ID and password are required.");
    }
    const result = await service.authenticate(body.userId, body.password);
    if (result.kind === "busy") {
      response.set("Retry-After", "1");
      securityEvents.record("login_limited", response);
      throw new HttpError(429, "TOO_MANY_REQUESTS", "Too many sign-in attempts. Try again later.");
    }
    if (result.kind === "denied") {
      securityEvents.record("login_rejected", response);
      throw new HttpError(401, "INVALID_CREDENTIALS", "The user ID or password is incorrect.");
    }
    securityEvents.record("login_accepted", response);
    response.status(200).json(result.session);
  };
}

export = { login };
