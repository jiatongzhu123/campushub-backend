import express = require("express");
import handleMalformedJson = require("./middleware/json-error.middleware");
import createCorsMiddleware = require("./middleware/clientOrigin");
import errorHandler = require("./middleware/errorHandler");
import authConfig = require("./config/auth");
import authService = require("./services/auth.service");
import type { AuthConfiguration } from "./config/auth";
import securityEvents = require("./middleware/securityEvents");
import createAuthRouter = require("./routes/auth.routes");
import healthRouter = require("./routes/health.routes");
import createReservationRouter = require("./routes/reservation.routes");

function createApp(
  configuration: AuthConfiguration = authConfig.readAuthConfiguration(process.env),
  clientOrigin: string | undefined = process.env.CLIENT_ORIGIN,
): express.Express {
  const app: express.Express = express();
  const authentication = authService.createAuthService(configuration);

  app.disable("x-powered-by");
  app.use(securityEvents.correlateRequest);
  app.use("/api/v1", createCorsMiddleware(clientOrigin));
  app.use(express.json({ limit: "16kb" }));
  app.use(handleMalformedJson);
  app.use("/api/v1", healthRouter);
  app.use("/api/v1", createAuthRouter(authentication));
  app.use("/api/v1", createReservationRouter(authentication));
  app.use(errorHandler);

  return app;
}

export = createApp;
