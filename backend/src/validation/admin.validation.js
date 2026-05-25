const { z } = require("zod");

const createProductSchema = z.object({
  sku: z.string().trim().min(1, "SKU is required"),
  name: z.string().trim().min(1, "Name is required"),
  description: z.string().optional(),
  price: z.number({ invalid_type_error: "Price must be a number" }),
  stock: z.number({ invalid_type_error: "Stock must be a number" }),
})

const updateProductSchema = z.object({
  name: z.string().trim().min(1, "Name is required").optional(),
  description: z.string().optional(),
  price: z.number({ invalid_type_error: "Price must be a number" }).optional(),
  stock: z.number({ invalid_type_error: "Stock must be a number" }).optional(),
})

module.exports = {
  createProductSchema,
  updateProductSchema
}