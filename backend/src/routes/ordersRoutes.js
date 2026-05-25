const express = require("express");
const asyncHandler = require("../utils/asyncHandler");
const ordersService = require("../services/ordersService");

const {
  createOrderSchema,
  listOrdersSchema,
} = require("../validation/orders.validation");

const router = express.Router();

router.post(
  "/",
  asyncHandler(async (req, res) => {
    const body = createOrderSchema.parse(req.body);

    const order = await ordersService.createOrder(body);

    res.status(201).json(order);
  })
);

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const query = listOrdersSchema.parse(req.query);

    const orders = await ordersService.listOrders(query);

    res.json(orders);
  })
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = parseInt(req.params.id, 10);

    if (isNaN(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order id",
      });
    }

    const order = await ordersService.getOrderById(id);

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    res.json(order);
  })
);

module.exports = router;
