const Redis = require("ioredis");
// FACTUAL ALIGNMENT: Pointing explicitly to the correct backend/src/config/env.js layout
const { REDIS_URL } = require("../config/env");

let redis;

if (!REDIS_URL) {
  // Defensive Guard: If Redis is completely optional in the architectural setup, 
  // provide a lightweight operational fallback rather than crashing the system.
  console.warn("WARNING: REDIS_URL is not configured. Cache and idempotency layers requiring Redis will be unavailable.");
  
  // Minimal mock implementation to prevent dependent files from breaking on import definitions
  redis = {
    on: () => {},
    get: async () => null,
    set: async () => "OK",
    del: async () => 1,
  };
} else {
  redis = new Redis(REDIS_URL, {
    // HARDENED: Defer connection establishment until an active operation is performed.
    // This allows the app server to boot smoothly even during brief infrastructure restarts.
    lazyConnect: true,
    
    // PRODUCTION STANDARD: Reconnect automatically over extended windows using exponential intervals
    retryStrategy(times) {
      const delay = Math.min(times * 100, 3000); // Caps retry wait duration to a stable 3 seconds max
      console.log(`Redis network connection interrupted. Initiating reconnection attempt #${times} in ${delay}ms...`);
      return delay;
    },
    
    // Ensure commands aren't killed instantly during brief structural infrastructure blips
    maxRetriesPerRequest: null, 
    enableReadyCheck: true,
  });

  // Structural Event Capture: Intercept background socket errors cleanly to prevent unhandled node runtime rejections
  redis.on("error", (err) => {
    console.error("CRITICAL: Redis Background Transport Exception:", err.message);
  });

  redis.on("connect", () => {
    console.log("Redis socket connection successfully established.");
  });
}

module.exports = redis;