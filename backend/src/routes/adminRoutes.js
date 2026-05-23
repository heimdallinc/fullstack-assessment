const express = require("express");
const { requireAdmin } = require("../middleware/auth");
const productsRepository = require("../repositories/productsRepository");

const router = express.Router();

router.use(requireAdmin);

function parsePositivePrice(value, field = "price") {
  const price = Number(value);
  if (!Number.isFinite(price) || price <= 0) {
    const error = new Error(`${field} must be a positive number`);
    error.status = 400;
    throw error;
  }
  return Number(price.toFixed(2));
}

function parseNonNegativeStock(value) {
  const stock = Number(value);
  if (!Number.isInteger(stock) || stock < 0) {
    const error = new Error("stock must be a non-negative integer");
    error.status = 400;
    throw error;
  }
  return stock;
}

function parseOptionalString(value, field) {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.trim() === "") {
    const error = new Error(`${field} must be a non-empty string`);
    error.status = 400;
    throw error;
  }
  return value.trim();
}

router.post("/products", async (req, res, next) => {
  try {
    const { sku, name, description, price, stock } = req.body;
    if (!sku || !name || price == null || stock == null) {
      return res
        .status(400)
        .json({ error: "sku, name, price, stock are required" });
    }
    // Validate at the API boundary so invalid admin input fails predictably before DB writes.
    const product = await productsRepository.createProduct({
      sku: parseOptionalString(sku, "sku"),
      name: parseOptionalString(name, "name"),
      description: description === undefined ? "" : String(description),
      price: parsePositivePrice(price),
      stock: parseNonNegativeStock(stock),
    });
    res.status(201).json(product);
  } catch (err) {
    next(err);
  }
});

router.patch("/products/:id", async (req, res, next) => {
  try {
    const { price, stock, description, name } = req.body;
    const product = await productsRepository.updateProduct(req.params.id, {
      price: price === undefined ? undefined : parsePositivePrice(price),
      stock: stock === undefined ? undefined : parseNonNegativeStock(stock),
      description: parseOptionalString(description, "description"),
      name: parseOptionalString(name, "name"),
    });
    if (!product) {
      return res.status(404).json({ error: "Product not found" });
    }
    res.json(product);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
