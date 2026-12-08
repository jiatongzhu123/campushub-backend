import mongoose = require("mongoose");
import databaseConfig = require("../config/database");
import demoResources = require("../services/demoResources.service");

async function run(): Promise<void> {
  const [flag, databaseName, ...extra] = process.argv.slice(2);
  if (flag !== "--database" || !databaseName || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,62}$/.test(databaseName) || extra.length !== 0) {
    console.error("Usage: node dist/scripts/seed-demo-resources.js --database <database-name>");
    process.exitCode = 1;
    return;
  }

  try {
    await databaseConfig.connectDatabase({ autoCreate: false, autoIndex: false });
    if (mongoose.connection.name !== databaseName) {
      console.error("The configured MongoDB database differs from --database. No resources were written.");
      process.exitCode = 1;
      return;
    }

    const inserted: number = await demoResources.seedDemoResources();
    console.info(`Demo resource seed complete. Inserted ${inserted} resource(s).`);
  } finally {
    await databaseConfig.disconnectDatabase();
  }
}

void run().catch((): void => {
  console.error("Demo resource seed failed. Check the database, permissions, and existing demo records.");
  process.exitCode = 1;
});
