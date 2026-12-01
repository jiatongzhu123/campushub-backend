import type { NextFunction, Request, RequestHandler, Response } from "express";
import HttpError = require("../errors/HttpError");

export interface RequestSchema {
  body?: ReadonlyMap<string, string>;
  query?: ReadonlyMap<string, string>;
  params?: ReadonlyMap<string, string>;
}

function checkFields(input: unknown, fields: ReadonlyMap<string, string> | undefined, part: string): void {
  if (input === undefined) {
    return;
  }
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new HttpError(400, "VALIDATION_ERROR", "Request " + part + " must be an object.");
  }
  for (const [key, value] of Object.entries(input) as Array<[string, unknown]>) {
    const invalidValueMessage: string | undefined = fields?.get(key);
    if (invalidValueMessage === undefined) {
      throw new HttpError(400, "VALIDATION_ERROR", "Unexpected field in request " + part + ".");
    }
    if (typeof value !== "string") {
      throw new HttpError(400, "VALIDATION_ERROR", invalidValueMessage);
    }
  }
}

function sanitize(schema: RequestSchema = {}): RequestHandler {
  return (request: Request, _response: Response, next: NextFunction): void => {
    checkFields(request.query, schema.query, "query");
    checkFields(request.params, schema.params, "parameters");
    checkFields(request.body, schema.body, "body");
    next();
  };
}

export = sanitize;
