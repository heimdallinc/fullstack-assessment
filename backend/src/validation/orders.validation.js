const { z } = require("zod");

const createOrderSchema = z.object({
  customerId: z.string(),
  totalAmount: z.number().positive(),
  items: z
    .array(
      z.object({
        productId: z.string(),
        quantity: z.number().int().positive(),
      })
    )
    .min(1),
});

const listOrdersSchema = z.object({
  limit: z.coerce.number().int().positive().max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

module.exports = {
  createOrderSchema,
  listOrdersSchema,
};