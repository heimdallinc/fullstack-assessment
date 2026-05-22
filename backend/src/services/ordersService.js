const ordersRepository = require("../repositories/ordersRepository");
const productsRepository = require("../repositories/productsRepository");
const paymentsRepository = require("../repositories/paymentsRepository");
const paymentGateway = require("./paymentGateway");
const redis = require("../db/redis");
const db = require("../db/postgres");

let io = null;

function setIOSocketInstance(socketIO) {
  io = socketIO;
}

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

async function createOrder({ customerId, items, totalAmount }) {
  if (!customerId || !Array.isArray(items) || items.length === 0) {
    const error = new Error("customerId and items are required");
    error.status = 400;
    throw error;
  }

  const enrichedItems = [];
  for (const item of items) {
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
    enrichedItems.push({
      productId: product.id,
      quantity: item.quantity,
      unitPrice: Number(product.price),
    });
  }

  for (const item of enrichedItems) {
    await productsRepository.decrementStock(item.productId, item.quantity, db);
  }

  const order = await ordersRepository.createOrder({
    customerId,
    totalAmount: Number(totalAmount),
    items: enrichedItems,
  });

  return order;
}

async function chargeOrder({ orderId, idempotencyKey }) {
  if (idempotencyKey) {
    const cached = await redis.get(`idem:${idempotencyKey}`);
    if (cached) {
      console.log(
        "[Idempotency] Cache HIT for key:",
        idempotencyKey,
        "Returning cached response.",
      );
      return JSON.parse(cached);
    }
    console.log(
      "[Idempotency] Cache MISS for key:",
      idempotencyKey,
      "Processing payment...",
    );
  }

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

  const payment = await paymentsRepository.createPayment({
    orderId: order.id,
    amount: gatewayResponse.chargedAmount,
    providerTxnId: gatewayResponse.providerTxnId,
    status: "SUCCESS",
    idempotencyKey,
  });

  const updatedOrder = await ordersRepository.markOrderAsPaid(order.id);

  // Emit socket event to update frontend
  if (io) {
    io.emit("order:status-updated", {
      orderId: updatedOrder.id,
      order: updatedOrder,
    });
  }

  if (idempotencyKey) {
    await redis.set(
      `idem:${idempotencyKey}`,
      JSON.stringify({ order: updatedOrder, payment }),
      "EX",
      3600,
    );
  }

  return { order: updatedOrder, payment };
}

async function processPaymentWebhook({
  providerEventId,
  orderId,
  eventType,
  payload,
}) {
  // Log webhook event first for audit trail
  await paymentsRepository.createWebhookEvent({
    providerEventId,
    orderId,
    eventType,
    payload,
  });

  if (eventType === "payment_succeeded") {
    // Check if order is already paid to prevent double-processing (idempotency)
    const existingOrder = await ordersRepository.getOrderById(orderId);
    if (!existingOrder) {
      console.warn(`[Webhook] Order ${orderId} not found, ignoring.`);
      return { accepted: true, message: "Order not found, ignored" };
    }

    if (existingOrder.status === "PAID") {
      console.log(
        `[Webhook] Order ${orderId} already paid, ignoring duplicate event.`,
      );
      return { accepted: true, message: "Order already paid" };
    }

    // Process payment update
    const updatedOrder = await ordersRepository.markOrderAsPaid(orderId);

    // Emit socket event to update frontend
    if (io) {
      console.log(
        `[Webhook] Emitting order:${updatedOrder.id} update to clients.`,
      );
      io.emit("order:status-updated", {
        orderId: updatedOrder.id,
        order: updatedOrder,
      });
    }
  } else if (eventType === "payment_failed") {
    // Handle failed payment if needed (e.g., update order status to FAILED)
    console.log(`[Webhook] Payment failed for order ${orderId}`);
    // TODO: Update order status if your business logic requires it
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
  setIOSocketInstance,
};
