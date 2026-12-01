import resourceModelModule = require("../models/Resource.model");
import mongoose = require("mongoose");
import type { ListPage, Resource, ResourceFilters } from "../types/reservation";

const { ResourceModel } = resourceModelModule;

async function getResources(filters: ResourceFilters = {}, page?: ListPage): Promise<Resource[]> {
  const query: ResourceFilters = {};
  if (filters.type !== undefined) {
    query.type = filters.type;
  }
  if (filters.isAvailable !== undefined) {
    query.isAvailable = filters.isAvailable;
  }
  const resources = ResourceModel.find(query, null, { maxTimeMS: 5000 });
  if (page !== undefined) {
    if (page.after !== undefined) {
      resources.where({ _id: { $gt: new mongoose.Types.ObjectId(page.after) } });
    }
    resources.sort({ _id: 1 }).limit(page.limit + 1);
  }
  const resourceDocuments = await resources.exec();

  return resourceDocuments.map(
    (resourceDocument): Resource => ({
      id: resourceDocument._id.toString(),
      name: resourceDocument.name,
      type: resourceDocument.type,
      location: resourceDocument.location,
      isAvailable: resourceDocument.isAvailable,
    }),
  );
}

export = { getResources };
