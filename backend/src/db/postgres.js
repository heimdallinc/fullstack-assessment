const { Pool } = require("pg");
const { DATABASE_URL } = require("../config/env");

// HARDENED: Configure production-ready pooling metrics to protect against connection stalls
const pool = new Pool({
  connectionString: DATABASE_URL,
  max: 10,                          // Maximum active clients allocated simultaneously
  idleTimeoutMillis: 30000,         // Close idle clients automatically after 30 seconds
  connectionTimeoutMillis: 5000,    // Return an error if a client connection takes longer than 5 seconds
});

// Structural Monitoring: Register connection lifecycle hooks to trace health metrics
pool.on("connect", () => {
  // Useful for real-time traffic analysis during debugging phases
  if (process.env.NODE_ENV !== "production") {
    console.log("Database Client Pool: A new database client connection has been allocated.");
  }
});

pool.on("error", (err) => {
  // CRITICAL: Prevent system crashes by capturing unexpected background socket connection failures
  console.error("CRITICAL DATABASE POOL EXCEPTION:", err.message);
});

// PRODUCTION STANDARD: Expose an explicit connection probe verification hook for the app bootstrap script
pool.verifyConnection = async () => {
  const client = await pool.connect();
  try {
    // Run a basic test query to confirm the connection is valid and responding
    await client.query("SELECT 1");
    console.log("Database connection pool verified successfully.");
    return true;
  } catch (error) {
    console.error("DATABASE INITIALIZATION FAILURE: Unable to verify network connection handshake:", error.message);
    throw error;
  } finally {
    // Safely return the test client back to the pool immediately
    client.release();
  }
};

module.exports = pool;