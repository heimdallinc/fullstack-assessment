require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { Umzug, PostgreSQLStorage } = require("umzug");
const pool = require("../src/db/postgres");

const umzug = new Umzug({
  // Persists the execution history in the database to prevent duplicate runs
  storage: new PostgreSQLStorage({ 
    pool: pool,
    tableName: "schema_migrations" 
  }),
  logger: console,
  // Pass the pool as execution context to the migrations
  context: pool,
  // Define the baseline execution directly inline without needing external migration files
  migrations: [
    {
      name: "001_baseline",
      up: async ({ context: dbContext }) => {
        const schemaPath = path.join(__dirname, "..", "src", "db", "schema.sql");
        const sql = fs.readFileSync(schemaPath, "utf8");

        console.log("Applying baseline database schema from schema.sql...");
        
        // Umzug automatically runs each migration execution block in a transaction wrapper
        await dbContext.query(sql);
      },
      down: async () => {
        // Left empty intentionally for baseline deployment
      }
    }
  ]
});

async function main() {
  console.log("Checking database sync status...");
  // Evaluates tracking logs and applies 001_baseline only if it hasn't run yet
  await umzug.up();
  console.log("Database synchronization completed successfully.");
}

main()
  .catch((err) => {
    console.error("Migration engine failure:", err);
    process.exit(1);
  })
  .finally(async () => {
    // Guarantees pool termination under both success and error branches
    await pool.end();
  });