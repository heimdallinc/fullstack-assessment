const express = require("express");
const productsRepository = require("../repositories/productsRepository");

const router = express.Router();
router.post("/:id/check-stock", async (req, res, next) => {
  try {
    const { id } = req.params;
    const { quantity = 1 } = req.body;

    const result = await productsRepository.checkStock(
      parseInt(id, 10),
      parseInt(quantity, 10),
    );

    if (!result.exists) {
      return res.status(404).json({ error: "Product not found" });
    }

    res.json({
      available: result.available,
      stock: result.stock,
      productId: parseInt(id, 10),
      requestedQuantity: quantity,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/", async (req, res, next) => {
  try {
    const products = await productsRepository.listProducts({ q: req.query.q });
    res.json(products);
  } catch (err) {
    next(err);
  }
});

router.get("/:id", async (req, res, next) => {
  try {
    const product = await productsRepository.getProductById(req.params.id);
    if (!product) {
      return res.status(404).json({ error: "Product not found" });
    }
    res.json(product);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
