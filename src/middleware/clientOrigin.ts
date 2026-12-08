import type { NextFunction, Request, RequestHandler, Response } from "express";

const allowedMethods: ReadonlySet<string> = new Set(["GET", "HEAD", "POST", "PATCH"]);
const loopbackHosts: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);

function readClientOrigin(value: string | undefined): string | undefined {
  if (!value || value === "pending") {
    return undefined;
  }

  if (URL.canParse(value)) {
    const origin: URL = new URL(value);
    const schemeAllowed: boolean = origin.protocol === "https:" ||
      (origin.protocol === "http:" && loopbackHosts.has(origin.hostname));
    if (origin.origin === value && schemeAllowed) {
      return value;
    }
  }

  throw new Error("CLIENT_ORIGIN must be a single HTTPS origin or loopback HTTP origin.");
}

function createCorsMiddleware(value: string | undefined): RequestHandler {
  const clientOrigin: string | undefined = readClientOrigin(value);

  return (request: Request, response: Response, next: NextFunction): void => {
    if (clientOrigin === undefined) {
      next();
      return;
    }

    response.vary("Origin");
    if (request.get("Origin") !== clientOrigin) {
      next();
      return;
    }

    const requestedMethod: string | undefined = request.get("Access-Control-Request-Method");
    if (request.method === "OPTIONS" && requestedMethod !== undefined) {
      response.vary("Access-Control-Request-Method");
      if (allowedMethods.has(requestedMethod)) {
        response.set("Access-Control-Allow-Origin", clientOrigin);
        response.set("Access-Control-Allow-Methods", [...allowedMethods].join(", "));
        response.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
      }
      response.status(204).end();
      return;
    }

    if (allowedMethods.has(request.method)) {
      response.set("Access-Control-Allow-Origin", clientOrigin);
      response.set("Access-Control-Expose-Headers", "X-Next-Cursor");
    }
    next();
  };
}

export = createCorsMiddleware;
