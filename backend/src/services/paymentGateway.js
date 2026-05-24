// const {
//   PAYMENT_FAILURE_RATE,
//   PAYMENT_DELAY_MIN_MS,
//   PAYMENT_DELAY_MAX_MS,
// } = require("../config/env");

// function delay(ms) {
//   return new Promise((resolve) => setTimeout(resolve, ms));
// }

// function randomBetween(min, max) {
//   return Math.floor(Math.random() * (max - min + 1)) + min;
// }

// async function charge({ orderId, amount }) {
//   const wait = randomBetween(PAYMENT_DELAY_MIN_MS, PAYMENT_DELAY_MAX_MS);
//   await delay(wait);

//   if (Math.random() < PAYMENT_FAILURE_RATE) {
//     const err = new Error("Payment gateway declined");
//     err.status = 502;
//     throw err;
//   }

//   return {
//     providerTxnId: `txn_${orderId}_${Date.now()}_${Math.floor(
//       Math.random() * 1e6,
//     )}`,
//     chargedAmount: amount,
//   };
// }

// module.exports = { charge };


const {
  PAYMENT_FAILURE_RATE,
  PAYMENT_DELAY_MIN_MS,
  PAYMENT_DELAY_MAX_MS,
} = require("../config/env");

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomBetween(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function generateTxnId(orderId) {
  return `txn_${orderId}_${Date.now()}_${Math.floor(
    Math.random() * 1e6,
  )}`;
}

function normalizeFailureRate(rate) {
  if (typeof rate !== "number") return 0;
  return Math.min(Math.max(rate, 0), 1);
}

async function charge({ orderId, amount }) {
  if (!orderId) {
    const error = new Error("orderId is required");
    error.status = 400;
    throw error;
  }

  if (!amount || amount <= 0) {
    const error = new Error("Valid payment amount is required");
    error.status = 400;
    throw error;
  }

  // simulate provider latency
  const wait = randomBetween(
    PAYMENT_DELAY_MIN_MS,
    PAYMENT_DELAY_MAX_MS,
  );
  await delay(wait);

  const failureRate =
    normalizeFailureRate(PAYMENT_FAILURE_RATE);

  // simulate provider decline
  if (Math.random() < failureRate) {
    const error = new Error("Payment gateway declined");
    error.status = 502;
    error.code = "PAYMENT_DECLINED";
    error.source = "PAYMENT_GATEWAY";
    throw error;
  }

  return {
    providerTxnId: generateTxnId(orderId),
    chargedAmount: amount,
    status: "SUCCESS",
  };
}

module.exports = { charge };