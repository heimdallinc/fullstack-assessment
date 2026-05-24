const crypto = require("crypto");
const express = require("express");
const ordersService = require("../services/ordersService");
const env = require("../config/env");

const router = express.Router();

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
    const sig = req.headers["x-webhook-signature"];
    if (!sig) {
      return res.status(401).json({ error: "Missing webhook signature" });
    }
    // Re-serialise the already-parsed body. Production would capture the raw
    // byte stream before JSON parsing so the HMAC covers the exact wire bytes.
    const expected = crypto
      .createHmac("sha256", env.WEBHOOK_SECRET)
      .update(JSON.stringify(req.body))
      .digest("hex");
    let valid = false;
    try {
      valid = crypto.timingSafeEqual(
        Buffer.from(sig, "hex"),
        Buffer.from(expected, "hex"),
      );
    } catch {
      // Buffer lengths differ — invalid hex or truncated header
    }
    if (!valid) {
      return res.status(401).json({ error: "Invalid webhook signature" });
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
