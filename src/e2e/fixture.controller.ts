import type { Request, RequestHandler, Response } from "express";
import fixtureService = require("./fixture.service");

function resetScenario(resetApp: () => void): RequestHandler {
  return async (_request: Request, response: Response): Promise<void> => {
    await fixtureService.clearReservations();
    resetApp();
    response.status(204).end();
  };
}

export = { resetScenario };
