const { z } = require("zod");

const listProductsSchema = z.object({
  q: z.string().trim().optional(),
});

module.exports = {
  listProductsSchema,
};