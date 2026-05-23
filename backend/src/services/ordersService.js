const ordersRepository = require("../repositories/ordersRepository");
const productsRepository = require("../repositories/productsRepository");
const paymentsRepository = require("../repositories/paymentsRepository");
const paymentGateway = require("./paymentGateway");
const redis = require("../db/redis");
const db = require("../db/postgres");

async function withTransaction(callback) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const result = await callback(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

async function createOrder({ customerId, items }) {
  if (!customerId || !Array.isArray(items) || items.length === 0) {
    const error = new Error("customerId and items are required");
    error.status = 400;
    throw error;
  }

  // Normalize the cart first so duplicate product rows are validated/reserved once.
  const quantitiesByProductId = new Map();
  for (const item of items) {
    const productId = Number(item.productId);
    const quantity = Number(item.quantity);

    if (!Number.isInteger(productId) || productId <= 0) {
      const error = new Error("Each item must include a valid productId");
      error.status = 400;
      throw error;
    }

    if (!Number.isInteger(quantity) || quantity <= 0) {
      const error = new Error("Each item quantity must be a positive integer");
      error.status = 400;
      throw error;
    }

    quantitiesByProductId.set(
      productId,
      (quantitiesByProductId.get(productId) || 0) + quantity,
    );
  }

  return withTransaction(async (client) => {
    const enrichedItems = [];

    // Lock products in a deterministic order to prevent oversells and reduce deadlock risk.
    for (const [productId, quantity] of [
      ...quantitiesByProductId.entries(),
    ].sort(([a], [b]) => a - b)) {
      const product = await productsRepository.getProductByIdForUpdate(
        productId,
        client,
      );
      if (!product) {
        const error = new Error(`Product ${productId} not found`);
        error.status = 404;
        throw error;
      }
      if (product.stock < quantity) {
        const error = new Error(`Insufficient stock for ${product.name}`);
        error.status = 409;
        throw error;
      }

      enrichedItems.push({
        productId: product.id,
        quantity,
        unitPrice: Number(product.price),
      });
    }

    // Stock updates and order inserts share the same transaction for all-or-nothing checkout.
    for (const item of enrichedItems) {
      await productsRepository.decrementStock(
        item.productId,
        item.quantity,
        client,
      );
    }

    // Never trust client-submitted totals; derive the order total from locked product prices.
    const totalAmount = enrichedItems.reduce(
      (sum, item) => sum + item.unitPrice * item.quantity,
      0,
    );

    return ordersRepository.createOrder(
      {
        customerId,
        totalAmount: Number(totalAmount.toFixed(2)),
        items: enrichedItems,
      },
      client,
    );
  });
}

async function chargeOrder({ orderId, idempotencyKey }) {
  const cacheKey = idempotencyKey ? `idem:${idempotencyKey}` : null;
  const lockKey = idempotencyKey ? `idem:${idempotencyKey}:lock` : null;
  let lockAcquired = false;

  if (cacheKey) {
    const cached = await redis.get(cacheKey);
    if (cached) {
      return JSON.parse(cached);
    }

    const existingPayment =
      await paymentsRepository.findPaymentByIdempotencyKey(idempotencyKey);
    if (existingPayment) {
      if (Number(existingPayment.orderId) !== Number(orderId)) {
        const error = new Error(
          "Idempotency key was already used for another order",
        );
        error.status = 409;
        throw error;
      }

      const existingOrder = await ordersRepository.getOrderById(orderId);
      return { order: existingOrder, payment: existingPayment };
    }

    // A short-lived Redis lock closes the race where two identical keys miss cache together.
    const lockResult = await redis.set(lockKey, "1", "NX", "EX", 60);
    if (lockResult !== "OK") {
      const error = new Error(
        "Payment request with this idempotency key is already in progress",
      );
      error.status = 409;
      throw error;
    }
    lockAcquired = true;
  }

  try {
    const result = await withTransaction(async (client) => {
      // Lock the order while checking status so only one charge can transition it to PAID.
      const order = await ordersRepository.getOrderByIdForUpdate(
        orderId,
        client,
      );
      if (!order) {
        const error = new Error("Order not found");
        error.status = 404;
        throw error;
      }

      if (order.status !== "PENDING") {
        const error = new Error("Only pending orders can be charged");
        error.status = 409;
        throw error;
      }

      const gatewayResponse = await paymentGateway.charge({
        orderId: order.id,
        amount: order.totalAmount,
      });

      const payment = await paymentsRepository.createPayment(
        {
          orderId: order.id,
          amount: gatewayResponse.chargedAmount,
          providerTxnId: gatewayResponse.providerTxnId,
          status: "SUCCESS",
          idempotencyKey,
        },
        client,
      );

      const updatedOrder = await ordersRepository.markOrderAsPaid(
        order.id,
        client,
      );

      return { order: updatedOrder, payment };
    });

    if (cacheKey) {
      await redis.set(cacheKey, JSON.stringify(result), "EX", 3600);
    }

    return result;
  } finally {
    if (lockAcquired) {
      await redis.del(lockKey);
    }
  }
}

async function processPaymentWebhook({
  providerEventId,
  orderId,
  eventType,
  payload,
}) {
  if (!providerEventId || !orderId || !eventType) {
    const error = new Error(
      "providerEventId, orderId, and eventType are required",
    );
    error.status = 400;
    throw error;
  }

  return withTransaction(async (client) => {
    const event = await paymentsRepository.createWebhookEvent(
      {
        providerEventId,
        orderId,
        eventType,
        payload,
      },
      client,
    );

    if (!event) {
      return { accepted: true, duplicate: true };
    }

    if (eventType === "payment_succeeded") {
      // Lock status updates so webhook retries cannot race with manual payment flows.
      const order = await ordersRepository.getOrderByIdForUpdate(
        orderId,
        client,
      );
      if (!order) {
        const error = new Error("Order not found");
        error.status = 404;
        throw error;
      }

      if (order.status === "PENDING") {
        await ordersRepository.markOrderAsPaid(orderId, client);
      }
    }

    return { accepted: true, duplicate: false };
  });
}

async function getOrderById(orderId) {
  const order = await ordersRepository.getOrderWithDetails(orderId);
  if (!order) {
    const error = new Error("Order not found");
    error.status = 404;
    throw error;
  }
  return order;
}

async function listOrders(params) {
  return ordersRepository.listOrders(params);
}

module.exports = {
  createOrder,
  chargeOrder,
  processPaymentWebhook,
  getOrderById,
  listOrders,
};
