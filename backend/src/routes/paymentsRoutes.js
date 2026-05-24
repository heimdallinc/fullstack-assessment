// const express = require("express");
// const ordersService = require("../services/ordersService");

// const router = express.Router();

// router.post("/charge", async (req, res, next) => {
//   try {
//     const { orderId } = req.body;
//     const idempotencyKey = req.header("Idempotency-Key");
//     const result = await ordersService.chargeOrder({ orderId, idempotencyKey });
//     res.json(result);
//   } catch (err) {
//     next(err);
//   }
// });

// router.post("/webhook", async (req, res, next) => {
//   try {
//     const { providerEventId, orderId, eventType, payload } = req.body;
//     const result = await ordersService.processPaymentWebhook({
//       providerEventId,
//       orderId,
//       eventType,
//       payload,
//     });
//     res.json(result);
//   } catch (err) {
//     next(err);
//   }
// });

// module.exports = router;


const express = require("express");
const asyncHandler = require("../utils/asyncHandler");
const ordersService = require("../services/ordersService");

const {
  chargeOrderSchema,
  paymentWebhookSchema,
} = require("../validation/payment.validation");

const router = express.Router();

router.post(
  "/charge",
  asyncHandler(async (req, res) => {
    const body = chargeOrderSchema.parse(req.body);

    const idempotencyKey = req.header("Idempotency-Key");

    if (!idempotencyKey) {
      return res.status(400).json({
        success: false,
        message: "Missing Idempotency-Key header",
      });
    }

    const result = await ordersService.chargeOrder({
      ...body,
      idempotencyKey,
    });

    res.json(result);
  })
);

router.post(
  "/webhook",
  asyncHandler(async (req, res) => {
    const body = paymentWebhookSchema.parse(req.body);

    const result = await ordersService.processPaymentWebhook(body);

    res.json(result);
  })
);

module.exports = router;