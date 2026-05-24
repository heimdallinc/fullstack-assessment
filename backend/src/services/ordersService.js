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

  const client = await db.connect();

  try {
    await client.query("BEGIN");

    const enrichedItems = [];

    for (const item of items) {
      if (!item.quantity || item.quantity <= 0) {
        const error = new Error("Item quantity must be greater than 0");
        error.status = 400;
        throw error;
      }

      const product = await productsRepository.getProductById(item.productId);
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

      const updated = await productsRepository.decrementStock(
        item.productId,
        item.quantity,
        client
      );

      if (!updated) {
        const error = new Error(`Insufficient stock for ${product.name}`);
        error.status = 409;
        
        throw error;
      }

      enrichedItems.push({
        productId: product.id,
        quantity: item.quantity,
        unitPrice: Number(product.price),
      });
    }

    const totalAmount = enrichedItems.reduce(
      (sum, item) => sum + item.quantity * item.unitPrice,
      0
    );

    const order = await ordersRepository.createOrder(
      {
        customerId,
        totalAmount: Number(totalAmount),
        items: enrichedItems,
      },
      client
    );

    await client.query("COMMIT");
    return order;

  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

async function chargeOrder({ orderId, idempotencyKey }) {
  if (idempotencyKey) {
    const cached = await redis.get(`idem:${idempotencyKey}`);

    if (cached) {
      return JSON.parse(cached);
    }
  }

  const result = await withTransaction(async (client) => {
    const lockedOrder = await ordersRepository.getOrderByIdForUpdate(
      orderId,
      client
    );

    if (!lockedOrder) {
      const error = new Error("Order not found");
      error.status = 404;
      throw error;
    }

    if (lockedOrder.status !== "PENDING") {
      const error = new Error("Only pending orders can be charged");
      error.status = 409;
      throw error;
    }

    const gatewayResponse = await paymentGateway.charge({
      orderId: lockedOrder.id,
      amount: lockedOrder.totalAmount,
    });

    if (!gatewayResponse.success) {
      await paymentsRepository.createPayment(
        {
          orderId: lockedOrder.id,
          amount: lockedOrder.totalAmount,
          providerTxnId: gatewayResponse.providerTxnId,
          status: "FAILED",
          idempotencyKey,
        },
        client
      );

      const error = new Error("Payment failed");
      error.status = 402;
      throw error;
    }

    const payment = await paymentsRepository.createPayment(
      {
        orderId: lockedOrder.id,
        amount: gatewayResponse.chargedAmount,
        providerTxnId: gatewayResponse.providerTxnId,
        status: "SUCCESS",
        idempotencyKey,
      },
      client
    );

    const updatedOrder = await ordersRepository.markOrderAsPaid(
      lockedOrder.id,
      client
    );

    return {
      order: updatedOrder,
      payment,
    };
  });

  if (idempotencyKey) {
    await redis.set(
      `idem:${idempotencyKey}`,
      JSON.stringify(result),
      "EX",
      3600
    );
  }

  return result;
}

async function processPaymentWebhook({
  providerEventId,
  orderId,
  eventType,
  payload,
}) {
  try {
  await paymentsRepository.createWebhookEvent({
    providerEventId,
    orderId,
    eventType,
    payload,
  });
} catch (err) {
  // Duplicate webhook event already processed
  if (err.code === "23505") {
    return { accepted: true, duplicate: true };
  }

  throw err;
}

  if (eventType === "payment_succeeded") {
    await ordersRepository.markOrderAsPaid(orderId);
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
