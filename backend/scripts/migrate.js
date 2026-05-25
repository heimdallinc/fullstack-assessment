// require("dotenv").config();
// const fs = require("fs");
// const path = require("path");
// const pool = require("../src/db/postgres");

// async function main() {
//   const schemaPath = path.join(__dirname, "..", "src", "db", "schema.sql");
//   const sql = fs.readFileSync(schemaPath, "utf8");

//   const client = await pool.connect();
//   try {
//     await client.query(sql);
//     console.log("Migration completed");
//   } finally {
//     client.release();
//     await pool.end();
//   }
// }

// main().catch((err) => {
//   console.error("Migration failed", err);
//   process.exit(1);
// });


// require("dotenv").config();
// const fs = require("fs");
// const path = require("path");
// const pool = require("../src/db/postgres");

// async function main() {
//   const schemaPath = path.join(__dirname, "..", "src", "db", "schema.sql");

//   if (!fs.existsSync(schemaPath)) {
//     throw new Error("schema.sql not found");
//   }

//   const sql = fs.readFileSync(schemaPath, "utf8");
//   const client = await pool.connect();

//   try {
//     await client.query("BEGIN");
//     await client.query(sql);
//     await client.query("COMMIT");
//     console.log("Migration completed");
//   } catch (err) {
//     await client.query("ROLLBACK");
//     throw err;
//   } finally {
//     client.release();
//   }
// }

// main()
//   .catch((err) => {
//     console.error("Migration failed", err);
//     process.exitCode = 1;
//   })
//   .finally(async () => {
//     await pool.end();
//   });

require("dotenv").config();
const fs = require("fs");
const path = require("path");
const pool = require("../src/db/postgres");

async function main() {
  const schemaPath = path.join(__dirname, "..", "src", "db", "schema.sql");

  if (!fs.existsSync(schemaPath)) {
    throw new Error("schema.sql not found");
  }

  const sql = fs.readFileSync(schemaPath, "utf8");
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const statements = sql
      .split(";")
      .map(s => s.trim())
      .filter(Boolean);

    for (const statement of statements) {
      await client.query(statement);
    }

    await client.query("COMMIT");
    console.log("Migration completed");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

main()
  .catch((err) => {
    console.error("Migration failed", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });