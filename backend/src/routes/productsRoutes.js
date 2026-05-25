const express = require("express");
const asyncHandler = require("../utils/asyncHandler");
const productsRepository = require("../repositories/productsRepository");

const {
  listProductsSchema,
} = require("../validation/products.validation");

const router = express.Router();

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const query = listProductsSchema.parse(req.query);

    const products = await productsRepository.listProducts(query);

    res.json(products);
  })
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = parseInt(req.params.id, 10);

    if (isNaN(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product id",
      });
    }

    const product = await productsRepository.getProductById(id);

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    res.json(product);
  })
);

module.exports = router;