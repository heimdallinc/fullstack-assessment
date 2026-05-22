const express = require("express");
const productsRepository = require("../repositories/productsRepository");

const router = express.Router();

// Helper to get io instance from app
function getIO(req) {
  return req.app.get("io");
}

router.post("/products", async (req, res, next) => {
  try {
    console.log("[AdminRoute] Creating product. req.body:", req.body);

    // Validate that req.body exists and has required fields
    if (!req.body) {
      console.error(
        "[AdminRoute] req.body is undefined. Check middleware and request headers.",
      );
      return res.status(400).json({
        error:
          "Request body is missing. Ensure Content-Type is application/json",
      });
    }

    const { sku, name, description, price, stock } = req.body;
    if (!sku || !name || price == null || stock == null) {
      console.log(
        "[AdminRoute] Validation failed for product creation. Missing fields:",
        { sku, name, price, stock },
      );
      return res
        .status(400)
        .json({ error: "sku, name, price, stock are required" });
    }
    const product = await productsRepository.createProduct({
      sku,
      name,
      description,
      price,
      stock,
    });

    // Emit socket event for real-time updates
    const io = getIO(req);
    if (io) {
      io.emit("product:updated", { action: "created", product });
    }

    console.log("[AdminRoute] Product created:", product.id);
    res.status(201).json(product);
  } catch (err) {
    console.error(
      "[AdminRoute] Error creating product:",
      err.message,
      err.stack,
    );
    next(err);
  }
});

router.delete("/products/:id", async (req, res, next) => {
  try {
    console.log("[AdminRoute] Deleting product:", req.params.id);
    const deleted = await productsRepository.deleteProduct(req.params.id);
    if (!deleted) {
      console.log("[AdminRoute] Product not found:", req.params.id);
      return res.status(404).json({ error: "Product not found" });
    }

    // Emit socket event for real-time updates
    const io = getIO(req);
    if (io) {
      io.emit("product:updated", {
        action: "deleted",
        productId: parseInt(req.params.id, 10),
      });
    }

    console.log("[AdminRoute] Product deleted:", req.params.id);
    res.json({ message: "Product deleted successfully" });
  } catch (err) {
    console.error(
      "[AdminRoute] Error deleting product:",
      err.message,
      err.stack,
    );
    next(err);
  }
});

router.patch("/products/:id", async (req, res, next) => {
  try {
    console.log(
      "[AdminRoute] Updating product:",
      req.params.id,
      "req.body:",
      req.body,
    );

    // Validate that req.body exists
    if (!req.body) {
      
      return res.status(400).json({
        error:
          "Request body is missing. Ensure Content-Type is application/json",
      });
    }

    const { price, stock, description, name } = req.body;
    const product = await productsRepository.updateProduct(req.params.id, {
      price,
      stock,
      description,
      name,
    });
    if (!product) {
     
      return res.status(404).json({ error: "Product not found" });
    }

    // Emit socket event for real-time updates
    const io = getIO(req);
    if (io) {
      io.emit("product:updated", { action: "updated", product });
    }
    res.json(product);
  } catch (err) {
    console.error(
      "[AdminRoute] Error updating product:",
      err.message,
      err.stack,
    );
    next(err);
  }
});

module.exports = router;
