const { z } = require("zod");

const chargeOrderSchema = z.object({
  orderId: z.number().int().positive(),
});

const paymentWebhookSchema = z.object({
  providerEventId: z.string().min(1),
  orderId: z.number().int().positive(),
  eventType: z.string().min(1),
  payload: z.any(),
});

module.exports = {
  chargeOrderSchema,
  paymentWebhookSchema,
};