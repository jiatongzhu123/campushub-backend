import assert = require("node:assert/strict");
import type { ClientSession } from "mongoose";
import nodeTest = require("node:test");
import resourceModelModule = require("../models/Resource.model");
import reservationModelModule = require("../models/Reservation.model");

function stubBookingStorage(context: nodeTest.TestContext): void {
  const session = {} as ClientSession;
  const transaction = nodeTest.mock.method(reservationModelModule.ReservationModel.db, "transaction",
    async (operation: (session: ClientSession) => Promise<unknown>): Promise<unknown> => operation(session));
  const resource = nodeTest.mock.method(resourceModelModule.ResourceModel, "updateOne",
    (filter: { isAvailable: boolean }, update: unknown, options: { session: ClientSession }) => {
      assert.equal(filter.isAvailable, true);
      assert.deepEqual(update, { $inc: { reservationVersion: 1 } });
      assert.equal(options.session, session);
      return { exec: async (): Promise<{ matchedCount: number }> => ({ matchedCount: 1 }) };
    });
  context.after((): void => {
    resource.mock.restore();
    transaction.mock.restore();
  });
}

export = stubBookingStorage;
