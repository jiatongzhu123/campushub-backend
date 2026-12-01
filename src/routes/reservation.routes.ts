import express = require("express");
import reservationController = require("../controllers/reservation.controller");
import resourceController = require("../controllers/resource.controller");
import auth = require("../middleware/auth");
import sanitize = require("../middleware/sanitize");
import type { AuthService } from "../services/auth.service";
import listPagination = require("../controllers/listPagination");

const bookingMessage: string = "resourceId, userId, startTime, and endTime must be non-empty strings.";
const bookingFields = new Map<string, string>([
  ["resourceId", bookingMessage], ["userId", bookingMessage],
  ["startTime", bookingMessage], ["endTime", bookingMessage],
]);
const resourceFilters = new Map<string, string>([
  ...listPagination.queryFields,
  ["type", "type must be ROOM, EQUIPMENT, or LAB."],
  ["isAvailable", 'isAvailable must be "true" or "false".'],
]);

function createReservationRouter(service: AuthService): express.Router {
  const router: express.Router = express.Router();
  const authenticate: express.RequestHandler = auth.requireAuthentication(service);

  router.get("/resources", sanitize({ query: resourceFilters }), resourceController.getResources);
  router.post("/reservations", authenticate, sanitize({ body: bookingFields }), reservationController.createReservation);
  router.get("/reservations/user/:userId", authenticate, sanitize({
    params: new Map([["userId", "userId must be a non-empty string."]]),
    query: listPagination.queryFields,
  }), reservationController.getUserReservations);
  router.patch("/reservations/:id/cancel", authenticate, sanitize({
    params: new Map([["id", "id must be a valid MongoDB ObjectId."]]),
  }), reservationController.cancelReservation);
  return router;
}

export = createReservationRouter;
