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

  const itemMap = {};
  for (const item of items) {
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      const error = new Error("Invalid quantity: must be a positive integer");
      error.status = 400;
      throw error;
    }
    itemMap[item.productId] = (itemMap[item.productId] || 0) + item.quantity;
  }

  const consolidatedItems = Object.keys(itemMap).map(id => ({
    productId: Number(id),
    quantity: itemMap[id]
  }));

  return await withTransaction(async (client) => {
    let totalCents = 0;
    const enrichedItems = [];
    const productIds = consolidatedItems.map(item => item.productId);
    const products = await productsRepository.getProductsByIdsForUpdate(productIds, client);

    const productMap = {};
    for (const p of products) {
      productMap[p.id] = p;
    }

    for (const item of consolidatedItems) {
      const product = productMap[item.productId];

      if (!product) {
        const error = new Error(`Product ${item.productId} not found`);
        error.status = 404;
        throw error;
      }
      if (product.stock < item.quantity) {
        const error = new Error(`Insufficient stock for ${product.name}`);
        error.status = 409;
        throw error;
      }

      const unitPrice = Number(product.price);
      const unitPriceInCents = Math.round(unitPrice * 100);
      totalCents += unitPriceInCents * item.quantity;

      enrichedItems.push({
        productId: product.id,
        quantity: item.quantity,
        unitPrice: unitPrice,
      });
    }

    await productsRepository.bulkDecrementStock(consolidatedItems, client);
    const calculatedTotalAmount = totalCents / 100;

    const order = await ordersRepository.createOrder({
      customerId,
      totalAmount: calculatedTotalAmount,
      items: enrichedItems,
    }, client);

    return order;
  });
}

async function chargeOrder({ orderId, idempotencyKey }) {
  let lockAcquired = false;

  if (idempotencyKey) {
    try {
      const cached = await redis.get(`idem:${idempotencyKey}`);
      if (cached) return JSON.parse(cached);

      const acquiredLock = await redis.set(`lock:${idempotencyKey}`, "PROCESSING", "EX", 10, "NX");
      if (!acquiredLock) {
        const error = new Error("Payment is already processing");
        error.status = 409;
        throw error;
      }
      lockAcquired = true;
    } catch (err) {
      if (err.status === 409) throw err;
      console.warn("Redis unavailable, proceeding without idempotency guard:", err.message);
    }
  }

  try {
    const order = await ordersRepository.getOrderById(orderId);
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

    const result = await withTransaction(async (client) => {
      const payment = await paymentsRepository.createPayment({
        orderId: order.id,
        amount: gatewayResponse.chargedAmount,
        providerTxnId: gatewayResponse.providerTxnId,
        status: "SUCCESS",
        idempotencyKey,
      }, client);

      const updatedOrder = await ordersRepository.markOrderAsPaid(order.id, client);

      return { order: updatedOrder, payment };
    });

    if (idempotencyKey) {
      await redis.set(
        `idem:${idempotencyKey}`,
        JSON.stringify(result),
        "EX",
        3600,
      );
    }

    return result;

  } finally {
    if (idempotencyKey) {
      await redis.del(`lock:${idempotencyKey}`);
    }
  }
}

async function processPaymentWebhook({
  providerEventId,
  orderId,
  eventType,
  payload,
}) {
  return await withTransaction(async (client) => {
    if (!providerEventId || !orderId || !eventType) {
      const error = new Error("Missing required webhook fields");
      error.status = 400;
      throw error;
    }
    const order = await ordersRepository.getOrderByIdForUpdate(orderId, client);

    if (!order) {
      const error = new Error("Order not found");
      error.status = 404;
      throw error;
    }

    try {
      await paymentsRepository.createWebhookEvent({
        providerEventId,
        orderId,
        eventType,
        payload,
      }, client);
    } catch (error) {
      if (error.code === '23505') {
        return { accepted: true, note: "Duplicate webhook ignored" };
      }
      throw error;
    }
    if (eventType === "payment_succeeded" && order.status === "PENDING") {
      await ordersRepository.markOrderAsPaid(order.id, client);
    }

    return { accepted: true };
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
