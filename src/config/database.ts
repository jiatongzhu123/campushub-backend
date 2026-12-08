import mongoose = require("mongoose");

const serverPort: number = Number(process.env.PORT ?? 3000);

function getMongoDbUri(): string {
  const mongoDbUri: string | undefined = process.env.MONGODB_URI;
  if (mongoDbUri === undefined || mongoDbUri.trim().length === 0) {
    throw new Error("MONGODB_URI environment variable is required.");
  }

  return mongoDbUri;
}

async function connectDatabase(options?: mongoose.ConnectOptions): Promise<void> {
  const mongoDbUri: string = getMongoDbUri();
  await mongoose.connect(mongoDbUri, options);
  const db = mongoose.connection.db;
  const topology: { setName?: string; msg?: string } | undefined = await db?.admin().command({ hello: 1 });
  if (!topology?.setName && topology?.msg !== "isdbgrid") {
    throw new Error("Reservation transactions require a MongoDB replica set or sharded cluster.");
  }
}

export = { connectDatabase, disconnectDatabase: mongoose.disconnect.bind(mongoose), serverPort };
