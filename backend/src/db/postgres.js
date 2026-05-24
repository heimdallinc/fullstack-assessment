// const { Pool } = require("pg");
// const { DATABASE_URL } = require("../config/env");

// const pool = new Pool({
//   connectionString: DATABASE_URL,
//   max: 10,
// });

// module.exports = pool;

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

// 👇 ADD IT HERE
console.log("PostgreSQL connection pool created with config");

pool.on("error", (err) => {
  console.error("Unexpected PostgreSQL pool error", err);
});

module.exports = pool;