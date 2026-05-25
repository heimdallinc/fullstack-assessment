// require("dotenv").config();

// module.exports = {
//   PORT: process.env.PORT || 3000,
//   DATABASE_URL: process.env.DATABASE_URL,
//   REDIS_URL: process.env.REDIS_URL,
//   PAYMENT_FAILURE_RATE: Number(process.env.PAYMENT_FAILURE_RATE || 0.1),
//   PAYMENT_DELAY_MIN_MS: Number(process.env.PAYMENT_DELAY_MIN_MS || 50),
//   PAYMENT_DELAY_MAX_MS: Number(process.env.PAYMENT_DELAY_MAX_MS || 600),
//   ADMIN_TOKEN: process.env.ADMIN_TOKEN || "change-me",
//   FRONTEND_ORIGIN: process.env.FRONTEND_ORIGIN || "http://localhost:5173",
//   WEBHOOK_SECRET: process.env.WEBHOOK_SECRET || "replace-me",
// };

const getEnv = (
  key,
  defaultValue
) => {
  const value = process.env[key] ?? defaultValue;

  if (value === undefined || value.trim() === "") {
    throw new Error(`Missing env variable: ${key}`);
  }

  return value;
};

const getNumberEnv = (
  key,
  defaultValue
) => {
  const raw =
    process.env[key] ??
    (defaultValue !== undefined ? String(defaultValue) : undefined);

  if (raw === undefined || raw.trim() === "") {
    throw new Error(`Missing env variable: ${key}`);
  }

  const parsed = Number(raw);

  if (Number.isNaN(parsed)) {
    throw new Error(`Invalid numeric env variable: ${key}`);
  }

  return parsed;
};



module.exports = {
  NODE_ENV: getEnv("NODE_ENV", "development"),
  PORT: getNumberEnv("PORT", 3000),
  DATABASE_URL: getEnv("DATABASE_URL"),
  REDIS_URL: getEnv("REDIS_URL"),
  ADMIN_TOKEN: getEnv("ADMIN_TOKEN"),
  WEBHOOK_SECRET: getEnv("WEBHOOK_SECRET"),
  FRONTEND_ORIGIN: getEnv("FRONTEND_ORIGIN", "http://localhost:5173"),
  PAYMENT_FAILURE_RATE: getNumberEnv( "PAYMENT_FAILURE_RATE", 0.1),
  PAYMENT_DELAY_MIN_MS: getNumberEnv("PAYMENT_DELAY_MIN_MS", 50),
  PAYMENT_DELAY_MAX_MS: getNumberEnv("PAYMENT_DELAY_MAX_MS",600 ),
};
