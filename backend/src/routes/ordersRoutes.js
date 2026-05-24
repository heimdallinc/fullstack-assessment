// const express = require("express");
// const ordersService = require("../services/ordersService");

// const router = express.Router();

// router.post("/", async (req, res, next) => {
//   try {
//     const { customerId, items, totalAmount } = req.body;
//     const order = await ordersService.createOrder({
//       customerId,
//       items,
//       totalAmount,
//     });
//     res.status(201).json(order);
//   } catch (err) {
//     next(err);
//   }
// });

// router.get("/", async (req, res, next) => {
//   try {
//     const limit = Number(req.query.limit) || 50;
//     const offset = Number(req.query.offset) || 0;
//     const orders = await ordersService.listOrders({ limit, offset });
//     res.json(orders);
//   } catch (err) {
//     next(err);
//   }
// });

// router.get("/:id", async (req, res, next) => {
//   try {
//     const order = await ordersService.getOrderById(req.params.id);
//     res.json(order);
//   } catch (err) {
//     next(err);
//   }
// });

// module.exports = router;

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
