import express = require("express");
import type { AuthService } from "../services/auth.service";
import auth = require("../middleware/auth");
import sanitize = require("../middleware/sanitize");
import authController = require("../controllers/auth.controller");

function createAuthRouter(service: AuthService): express.Router {
  const router: express.Router = express.Router();
  const message: string = "A valid user ID and password are required.";
  const fields = new Map<string, string>([["userId", message], ["password", message]]);
  router.post("/auth/login", auth.limitLoginAttempts(), sanitize({ body: fields }), authController.login(service));
  return router;
}

export = createAuthRouter;
