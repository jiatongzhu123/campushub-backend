import mongoose = require("mongoose");
import reservationModelModule = require("../models/Reservation.model");
import resourceModelModule = require("../models/Resource.model");
import type { CreateReservationDTO, ListPage, Reservation } from "../types/reservation";
import parseReservationDateTime = require("../utils/parseReservationDateTime");

const { ReservationModel } = reservationModelModule;
const { ResourceModel } = resourceModelModule;

type InvalidReservationReason = "INVALID_RESOURCE_ID" | "INVALID_TIME_RANGE";

type CreateReservationResult =
  | { kind: "created"; reservation: Reservation }
  | { kind: "conflict" }
  | { kind: "resourceNotFound" }
  | { kind: "resourceUnavailable" }
  | { kind: "invalid"; reason: InvalidReservationReason };

type CancelReservationResult =
  | { kind: "invalid" }
  | { kind: "notFound" }
  | { kind: "cancelled"; reservation: Reservation };

async function createReservation(
  input: CreateReservationDTO,
): Promise<CreateReservationResult> {
  if (!mongoose.Types.ObjectId.isValid(input.resourceId)) {
    return { kind: "invalid", reason: "INVALID_RESOURCE_ID" };
  }

  const startTime: Date | null = parseReservationDateTime(input.startTime);
  const endTime: Date | null = parseReservationDateTime(input.endTime);
  if (startTime === null || endTime === null || endTime.getTime() <= startTime.getTime()) {
    return { kind: "invalid", reason: "INVALID_TIME_RANGE" };
  }

  const resourceId: mongoose.Types.ObjectId = new mongoose.Types.ObjectId(
    input.resourceId,
  );
  return ReservationModel.db.transaction(async (session: mongoose.ClientSession): Promise<CreateReservationResult> => {
    // A real write on the shared resource forces concurrent booking transactions to contend.
    const resourceUpdate = await ResourceModel.updateOne(
      { _id: resourceId, isAvailable: true },
      { $inc: { reservationVersion: 1 } },
      { session },
    ).exec();
    if (resourceUpdate.matchedCount === 0) {
      const exists = await ResourceModel.exists({ _id: resourceId }).session(session).exec();
      return exists === null ? { kind: "resourceNotFound" } : { kind: "resourceUnavailable" };
    }

    const conflictingReservation = await ReservationModel.findOne()
      .where("resourceId")
      .equals(resourceId)
      .where("status")
      .in(["PENDING", "CONFIRMED"])
      .where("startTime")
      .lt(endTime.getTime())
      .where("endTime")
      .gt(startTime.getTime())
      .session(session)
      .exec();

    if (conflictingReservation !== null) {
      return { kind: "conflict" };
    }

    const reservationDocument = new ReservationModel({
      resourceId,
      userId: input.userId,
      startTime,
      endTime,
    });
    await reservationDocument.save({ session });

    return {
      kind: "created",
      reservation: {
        id: reservationDocument._id.toString(),
        resourceId: reservationDocument.resourceId.toString(),
        userId: reservationDocument.userId,
        startTime: reservationDocument.startTime.toISOString(),
        endTime: reservationDocument.endTime.toISOString(),
        status: reservationDocument.status,
      },
    };
  }, { readPreference: "primary", readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } });
}

async function getReservationsForUser(userId: string, page?: ListPage): Promise<Reservation[]> {
  const query = ReservationModel.find({ userId }, null, { maxTimeMS: 5000 });
  if (page !== undefined) {
    if (page.after !== undefined) {
      query.where({ _id: { $gt: new mongoose.Types.ObjectId(page.after) } });
    }
    query.sort({ _id: 1 }).limit(page.limit + 1);
  }
  const reservationDocuments = await query.exec();

  return reservationDocuments.map(
    (reservationDocument): Reservation => ({
      id: reservationDocument._id.toString(),
      resourceId: reservationDocument.resourceId.toString(),
      userId: reservationDocument.userId,
      startTime: reservationDocument.startTime.toISOString(),
      endTime: reservationDocument.endTime.toISOString(),
      status: reservationDocument.status,
    }),
  );
}

async function cancelReservation(id: string, userId: string): Promise<CancelReservationResult> {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return { kind: "invalid" };
  }

  const reservationId: mongoose.Types.ObjectId = new mongoose.Types.ObjectId(id);
  const updatedReservation = await ReservationModel.findOneAndUpdate(
    { _id: reservationId, userId, status: { $in: ["PENDING", "CONFIRMED"] } },
    { $set: { status: "CANCELLED" } },
    { returnDocument: "after", runValidators: true },
  ).exec();

  const reservationDocument =
    updatedReservation ?? (await ReservationModel.findOne({ _id: reservationId, userId, status: "CANCELLED" }).exec());
  if (reservationDocument === null) {
    return { kind: "notFound" };
  }
  return {
    kind: "cancelled",
    reservation: {
      id: reservationDocument._id.toString(),
      resourceId: reservationDocument.resourceId.toString(),
      userId: reservationDocument.userId,
      startTime: reservationDocument.startTime.toISOString(),
      endTime: reservationDocument.endTime.toISOString(),
      status: reservationDocument.status,
    },
  };
}

export = { createReservation, getReservationsForUser, cancelReservation };
