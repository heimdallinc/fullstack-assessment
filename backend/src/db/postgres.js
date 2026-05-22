const { Pool } = require("pg");
const { DATABASE_URL } = require("../config/env");

const pool = new Pool({
  connectionString: DATABASE_URL,
  max: 10,
  // Explicitly set the ssl mode to 'disable' for local development
  // This prevents SSL-related authentication issues
  ssl:
    process.env.NODE_ENV === "production"
      ? { rejectUnauthorized: false }
      : false,
  // Connection timeout settings
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 30000,
});

// Add error handling for the pool
pool.on("error", (err) => {
  console.error("[PostgresPool] Unexpected error on idle client", err);
  process.exit(-1);
});

module.exports = pool;
