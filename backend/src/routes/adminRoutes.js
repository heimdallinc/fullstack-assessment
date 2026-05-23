const express = require("express");
const productsRepository = require("../repositories/productsRepository");

const router = express.Router();

// TODO: Integrate global authentication middleware layer here (e.g., requireAdminAuth)
// router.use(requireAdminAuth);

router.post("/products", async (req, res, next) => {
  try {
    const { sku, name, description, price, stock } = req.body;

    // 1. HARDENED: Enforce rigid presence assertions
    if (!sku || !name || price == null || stock == null) {
      return res
        .status(400)
        .json({ error: "Required fields missing: sku, name, price, stock are required." });
    }

    // 2. HARDENED: Sanitize input data types and enforce non-negative boundaries
    const parsedPrice = parseFloat(price);
    const parsedStock = parseInt(stock, 10);

    if (isNaN(parsedPrice) || parsedPrice <= 0) {
      return res.status(400).json({ error: "Validation Failure: price must be a valid number greater than 0." });
    }
    if (isNaN(parsedStock) || parsedStock < 0) {
      return res.status(400).json({ error: "Validation Failure: stock must be a non-negative integer." });
    }

    const product = await productsRepository.createProduct({
      sku: String(sku).trim(),
      name: String(name).trim(),
      description: description ? String(description).trim() : "",
      price: parsedPrice,
      stock: parsedStock,
    });

    res.status(201).json(product);
  } catch (err) {
    // 3. HARDENED: Intercept explicit unique constraint collisions gracefully
    if (err.code === "23505" || err.message.includes("unique constraint")) {
      return res.status(409).json({ error: "Conflict Failure: A product with this SKU already exists." });
    }
    next(err);
  }
});

router.patch("/products/:id", async (req, res, next) => {
  try {
    const productId = parseInt(req.params.id, 10);
    if (isNaN(productId)) {
      return res.status(400).json({ error: "Validation Failure: Invalid product ID format." });
    }

    const { price, stock, description, name } = req.body;
    const updatePayload = {};

    // HARDENED: Perform type screening checks on optional patch items independently
    if (price !== undefined) {
      const parsedPrice = parseFloat(price);
      if (isNaN(parsedPrice) || parsedPrice <= 0) {
        return res.status(400).json({ error: "Validation Failure: price must be greater than 0." });
      }
      updatePayload.price = parsedPrice;
    }

    if (stock !== undefined) {
      const parsedStock = parseInt(stock, 10);
      if (isNaN(parsedStock) || parsedStock < 0) {
        return res.status(400).json({ error: "Validation Failure: stock must be a non-negative integer." });
      }
      updatePayload.stock = parsedStock;
    }

    if (description !== undefined) updatePayload.description = String(description).trim();
    if (name !== undefined) updatePayload.name = String(name).trim();

    const product = await productsRepository.updateProduct(productId, updatePayload);
    
    if (!product) {
      return res.status(404).json({ error: "Product not found" });
    }

    res.json(product);
  } catch (err) {
    if (err.code === "23505" || err.message.includes("unique constraint")) {
      return res.status(409).json({ error: "Conflict Failure: This SKU update collides with an existing product record." });
    }
    next(err);
  }
});

module.exports = router;