
const { Pool } = require("pg");
const { DATABASE_URL, NODE_ENV } = require("../config/env");

const pool = new Pool({
  connectionString: DATABASE_URL,
  max: Number(10),
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
  ssl:
    NODE_ENV === "production"
      ? { rejectUnauthorized: false }
      : false,
});

console.log("PostgreSQL connection pool created with config");

pool.on("error", (err) => {
  console.error("Unexpected PostgreSQL pool error", err);
});

module.exports = pool;