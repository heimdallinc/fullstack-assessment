const { z } = require("zod");

const chargeOrderSchema = z.object({
  orderId: z.string().min(1),
});

const paymentWebhookSchema = z.object({
  providerEventId: z.string().min(1),
  orderId: z.string().min(1),
  eventType: z.string().min(1),
  payload: z.any(),
});

module.exports = {
  chargeOrderSchema,
  paymentWebhookSchema,
};