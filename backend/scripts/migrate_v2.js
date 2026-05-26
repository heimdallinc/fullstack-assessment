require("dotenv").config();
const fs = require("fs");
const path = require("path");
const pool = require("../src/db/postgres");

async function main() {
  const sqlPath = path.join(__dirname, "..", "src", "db", "schema_v2.sql");
  const sql = fs.readFileSync(sqlPath, "utf8");

  const client = await pool.connect();
  try {
    await client.query(sql);
    console.log("Migration v2 completed");
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Migration v2 failed", err);
  process.exit(1);
});
