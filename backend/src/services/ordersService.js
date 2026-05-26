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

  return withTransaction(async (client) => {
    let serverTotal = 0;
    const enrichedItems = [];

    for (const item of items) {
      // Lock the product row to prevent concurrent stock races
      const product = await productsRepository.getProductByIdForUpdate(
        item.productId,
        client,
      );
      if (!product) {
        const error = new Error(`Product ${item.productId} not found`);
        error.status = 404;
        throw error;
      }
      if (product.stock < item.quantity) {
        const error = new Error(
          `Insufficient stock for product ${product.id}`,
        );
        error.status = 409;
        throw error;
      }
      enrichedItems.push({
        productId: product.id,
        quantity: item.quantity,
        unitPrice: Number(product.price),
      });
      serverTotal += Number(product.price) * item.quantity;
    }

    for (const item of enrichedItems) {
      const updated = await productsRepository.decrementStock(
        item.productId,
        item.quantity,
        client,
      );
      // Guard: if the atomic decrement returned nothing, stock raced to zero
      if (!updated) {
        const error = new Error(
          `Insufficient stock for product ${item.productId}`,
        );
        error.status = 409;
        throw error;
      }
    }

    // Always use the server-calculated total; ignore any client-supplied value
    const order = await ordersRepository.createOrder(
      {
        customerId,
        totalAmount: serverTotal,
        items: enrichedItems,
      },
      client,
    );

    return order;
  });
}

async function chargeOrder({ orderId, idempotencyKey }) {
  // Atomic idempotency check using SET NX so concurrent callers with the same
  // key cannot both proceed past this point simultaneously.
  if (idempotencyKey) {
    const cacheKey = `idem:${idempotencyKey}`;
    const cached = await redis.get(cacheKey);
    if (cached && cached !== "IN_PROGRESS") {
      return JSON.parse(cached);
    }

    // Claim the key atomically; if someone else already claimed it, reject
    const claimed = await redis.set(cacheKey, "IN_PROGRESS", "EX", 30, "NX");
    if (!claimed) {
      const error = new Error("Duplicate request in progress");
      error.status = 409;
      throw error;
    }
  }

  try {
    return await withTransaction(async (client) => {
      // Lock the order row so concurrent charge attempts serialize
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

      const result = { order: updatedOrder, payment };

      if (idempotencyKey) {
        // Overwrite the placeholder with the real result, keep 1-hour TTL
        await redis.set(
          `idem:${idempotencyKey}`,
          JSON.stringify(result),
          "EX",
          3600,
        );
      }

      return result;
    });
  } catch (err) {
    // If processing failed and we had claimed the key, release it so callers
    // can retry rather than seeing a misleading "duplicate in progress" error.
    if (idempotencyKey) {
      const current = await redis.get(`idem:${idempotencyKey}`);
      if (current === "IN_PROGRESS") {
        await redis.del(`idem:${idempotencyKey}`);
      }
    }
    throw err;
  }
}

async function processPaymentWebhook({
  providerEventId,
  orderId,
  eventType,
  payload,
}) {
  const event = await paymentsRepository.createWebhookEvent({
    providerEventId,
    orderId,
    eventType,
    payload,
  });

  // If ON CONFLICT DO NOTHING fired, this event was already processed
  if (!event) {
    return { accepted: true, duplicate: true };
  }

  if (eventType === "payment_succeeded") {
    // Only update if the order is still PENDING to avoid clobbering later states
    await ordersRepository.markOrderAsPaidIfPending(orderId);
  }

  return { accepted: true };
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
