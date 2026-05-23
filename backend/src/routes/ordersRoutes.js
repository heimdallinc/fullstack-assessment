const express = require("express");
const ordersService = require("../services/ordersService");

const router = express.Router();

router.post("/", async (req, res, next) => {
  try {
    const { customerId, items, totalAmount } = req.body;

    // 1. HARDENED: Enforce strict presence and array structure validation
    if (!customerId || !items || totalAmount == null) {
      return res.status(400).json({ error: "Validation Failure: customerId, items, and totalAmount are required fields." });
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: "Validation Failure: items field must be a non-empty array list." });
    }

    // 2. HARDENED: Ensure input amounts are parsed safely and validate basic boundaries
    const parsedTotal = parseFloat(totalAmount);
    if (isNaN(parsedTotal) || parsedTotal <= 0) {
      return res.status(400).json({ error: "Validation Failure: totalAmount must be a valid numeric calculation greater than 0." });
    }

    const order = await ordersService.createOrder({
      customerId: String(customerId).trim(),
      items,
      totalAmount: parsedTotal,
    });

    res.status(201).json(order);
  } catch (err) {
    next(err);
  }
});

router.get("/", async (req, res, next) => {
  try {
    // 3. HARDENED: Replace loose type-casting with strict, safe radix-based integer parsing
    const parsedLimit = parseInt(req.query.limit, 10);
    const parsedOffset = parseInt(req.query.offset, 10);

    const limit = isNaN(parsedLimit) ? 50 : Math.max(1, Math.min(parsedLimit, 100));
    const offset = isNaN(parsedOffset) ? 0 : Math.max(0, parsedOffset);

    const orders = await ordersService.listOrders({ limit, offset });
    res.json(orders);
  } catch (err) {
    next(err);
  }
});

router.get("/:id", async (req, res, next) => {
  try {
    const orderId = req.params.id;
    
    // Quick validation for basic string parameter structures
    if (!orderId || orderId.trim() === "") {
      return res.status(400).json({ error: "Validation Failure: Order lookup identifier string cannot be empty." });
    }

    const order = await ordersService.getOrderById(orderId);
    
    // 4. HARDENED: Return a clean semantic 404 status instead of returning an empty 'null' body with a 200 OK
    if (!order) {
      return res.status(404).json({ error: `Resource Not Found: An order with identifier '${orderId}' could not be located.` });
    }

    res.json(order);
  } catch (err) {
    next(err);
  }
});

module.exports = router;