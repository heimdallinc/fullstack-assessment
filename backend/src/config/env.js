require("dotenv").config();

// Define a rigorous fail-fast assertions list to catch systemic configuration gaps immediately
const mandatoryKeys = ["DATABASE_URL"];

// Strict verification loop to capture missing infrastructure entry points
for (const key of mandatoryKeys) {
  if (!process.env[key] || process.env[key].trim() === "") {
    throw new Error(`CRITICAL SYSTEM FAILURE: The required environment configuration variable "${key}" is missing or empty.`);
  }
}

// Separate security guard check targeting vulnerable fallback credentials when running live clusters
if (process.env.NODE_ENV === "production") {
  if (!process.env.ADMIN_TOKEN || process.env.ADMIN_TOKEN === "change-me") {
    throw new Error("CRITICAL SECURITY VIOLATION: ADMIN_TOKEN must be securely declared and cannot use default fallbacks in production.");
  }
  if (!process.env.WEBHOOK_SECRET || process.env.WEBHOOK_SECRET === "replace-me") {
    throw new Error("CRITICAL SECURITY VIOLATION: WEBHOOK_SECRET must be securely declared and cannot use default fallbacks in production.");
  }
}

// Safe numeric parsing helper that prevents NaN leakage and enforces explicit boundaries
function parseNumericConfig(value, defaultValue, minimumBound, maximumBound) {
  const parsed = Number(value || defaultValue);
  if (Number.isNaN(parsed) || parsed < minimumBound || parsed > maximumBound) {
    return defaultValue;
  }
  return parsed;
}

module.exports = {
  PORT: Number(process.env.PORT || 3000),
  DATABASE_URL: process.env.DATABASE_URL,
  REDIS_URL: process.env.REDIS_URL || null, // Express explicit intent instead of dropping undefined
  
  // Hardened validation limits checking that rates and bounds sit within acceptable operational scales
  PAYMENT_FAILURE_RATE: parseNumericConfig(process.env.PAYMENT_FAILURE_RATE, 0.1, 0.0, 1.0),
  PAYMENT_DELAY_MIN_MS: parseNumericConfig(process.env.PAYMENT_DELAY_MIN_MS, 50, 0, 60000),
  PAYMENT_DELAY_MAX_MS: parseNumericConfig(process.env.PAYMENT_DELAY_MAX_MS, 600, 0, 60000),
  
  ADMIN_TOKEN: process.env.ADMIN_TOKEN || "change-me",
  FRONTEND_ORIGIN: process.env.FRONTEND_ORIGIN || "http://localhost:5173",
  WEBHOOK_SECRET: process.env.WEBHOOK_SECRET || "replace-me",
};