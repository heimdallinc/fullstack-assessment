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

  // Collapse duplicate productIds so we lock/decrement each row once.
  const merged = new Map();
  for (const item of items) {
    const qty = Number(item.quantity);
    if (!Number.isInteger(qty) || qty <= 0) {
      const error = new Error("quantity must be a positive integer");
      error.status = 400;
      throw error;
    }
    merged.set(item.productId, (merged.get(item.productId) || 0) + qty);
  }

  // Lock product rows in a deterministic order to avoid deadlocks.
  const orderedIds = [...merged.keys()].sort((a, b) => Number(a) - Number(b));

  return withTransaction(async (client) => {
    const enrichedItems = [];
    let computedTotal = 0n; // accumulate in integer cents

    for (const productId of orderedIds) {
      const quantity = merged.get(productId);
      // FOR UPDATE: serializes concurrent orders for the same product.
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

      await productsRepository.decrementStock(productId, quantity, client);

      const unitCents = Math.round(Number(product.price) * 100);
      computedTotal += BigInt(unitCents) * BigInt(quantity);

      enrichedItems.push({
        productId: product.id,
        quantity,
        unitPrice: Number(product.price),
      });
    }

    const totalAmount = Number(computedTotal) / 100;

    return ordersRepository.createOrder(
      { customerId, totalAmount, items: enrichedItems },
      client, // create order + items in the same transaction
    );
  });
}

async function chargeOrder({ orderId, idempotencyKey }) {
  return withTransaction(async (client) => {
    const order = await ordersRepository.getOrderByIdForUpdate(orderId, client);

    if (!order || order.status !== "PENDING") {
      throw Object.assign(new Error("Only pending orders can be charged"), {
        status: 409,
      });
    }

    await ordersRepository.setOrderStatus(order.id, "CHARGING", client);

    let gatewayResponse;
    try {
      gatewayResponse = await paymentGateway.charge({
        orderId: order.id,
        amount: order.totalAmount,
      });
    } catch (err) {
      await ordersRepository.setOrderStatus(order.id, "PENDING", client);
      throw err;
    }

    try {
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

      await ordersRepository.markOrderAsPaid(order.id, client);

      return { order, payment };
    } catch (err) {
      // If duplicate idempotency key → fetch existing payment
      const existing =
        await paymentsRepository.findPaymentByIdempotencyKey(idempotencyKey);

      if (existing) {
        const order = await ordersRepository.getOrderById(existing.orderId);
        return { order, payment: existing };
      }

      throw err;
    }
  });
}
async function processPaymentWebhook({
  providerEventId,
  orderId,
  eventType,
  payload,
}) {
  if (!providerEventId) {
    const error = new Error("providerEventId is required");
    error.status = 400;
    throw error;
  }

  return withTransaction(async (client) => {
    try {
      await paymentsRepository.createWebhookEvent(
        { providerEventId, orderId, eventType, payload },
        client,
      );
    } catch (err) {
      if (err.code === "23505") {
        // Duplicate delivery — already processed, ack without re-applying.
        return { accepted: true, duplicate: true };
      }
      throw err;
    }

    if (eventType === "payment_succeeded") {
      const order = await ordersRepository.getOrderByIdForUpdate(
        orderId,
        client,
      );
      // Apply the paid transition from PENDING or CHARGING; never double-apply.
      if (order && (order.status === "PENDING" || order.status === "CHARGING")) {
        await ordersRepository.markOrderAsPaid(orderId, client);
      }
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