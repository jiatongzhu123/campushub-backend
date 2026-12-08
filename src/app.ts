import express = require("express");
import type { Server } from "node:http";
import databaseConfig = require("./config/database");
import createApp = require("./createApp");

async function startServer(): Promise<void> {
  const app: express.Express = createApp();
  await databaseConfig.connectDatabase();

  await new Promise<void>((resolve, reject): void => {
    const server: Server = app.listen(databaseConfig.serverPort, "0.0.0.0");
    server.once("error", reject);
    server.once("listening", resolve);
  });
  console.info(`CampusHub API listening on port ${databaseConfig.serverPort}`);
}

void startServer().catch(async (): Promise<void> => {
  console.error("CampusHub startup failed. Check authentication settings, MongoDB topology and connectivity, and PORT.");
  process.exitCode = 1;
  await databaseConfig.disconnectDatabase().catch((): void => {
    console.error("CampusHub database cleanup failed.");
  });
});
