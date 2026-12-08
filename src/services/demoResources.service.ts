import mongoose = require("mongoose");
import resourceModelModule = require("../models/Resource.model");
import type { ResourceDocument } from "../models/Resource.model";

type DemoResource = { _id: mongoose.Types.ObjectId } & Omit<ResourceDocument, "isAvailable" | "reservationVersion">;

const demoResources: readonly DemoResource[] = [
  { _id: new mongoose.Types.ObjectId("d52e1db90000000000000001"), name: "Demo Study Room", type: "ROOM", location: "CampusHub Demo Library" },
  { _id: new mongoose.Types.ObjectId("d52e1db90000000000000002"), name: "Demo 3D Printer", type: "EQUIPMENT", location: "CampusHub Demo Makerspace" },
];

async function seedDemoResources(): Promise<number> {
  let inserted: number = 0;
  for (const resource of demoResources) {
    const result = await resourceModelModule.ResourceModel.updateOne(
      resource,
      { $setOnInsert: { isAvailable: true } },
      { upsert: true, runValidators: true, maxTimeMS: 5000 },
    ).exec();
    inserted += result.upsertedCount;
  }
  return inserted;
}

export = { seedDemoResources };
