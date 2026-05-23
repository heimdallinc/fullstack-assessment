const express = require("express");
const crypto = require("crypto");
const { WEBHOOK_SECRET } = require("../config/env");
const ordersService = require("../services/ordersService");

const router = express.Router();

function isExpectedWebhookSecret(received) {
  if (!received || !WEBHOOK_SECRET) return false;
  const receivedBuffer = Buffer.from(received);
  const expectedBuffer = Buffer.from(WEBHOOK_SECRET);

  return (
    receivedBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(receivedBuffer, expectedBuffer)
  );
}

router.post("/charge", async (req, res, next) => {
  try {
    const { orderId } = req.body;
    const idempotencyKey = req.header("Idempotency-Key");
    const result = await ordersService.chargeOrder({ orderId, idempotencyKey });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post("/webhook", async (req, res, next) => {
  try {
    // The fake provider sends a shared secret header; reject forged browser/API calls.
    if (!isExpectedWebhookSecret(req.header("X-Webhook-Secret"))) {
      return res.status(401).json({ error: "Invalid webhook secret" });
    }

    const { providerEventId, orderId, eventType, payload } = req.body;
    const result = await ordersService.processPaymentWebhook({
      providerEventId,
      orderId,
      eventType,
      payload,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
