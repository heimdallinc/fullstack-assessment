const ordersRepository = require("../repositories/ordersRepository");
const productsRepository = require("../repositories/productsRepository");
const paymentsRepository = require("../repositories/paymentsRepository");
const paymentGateway = require("./paymentGateway");
const redis = require("../db/redis");
const db = require("../db/postgres");
const HTTP_STATUS = require("../http/status")
const withTransaction = require("../db/withTransaction");

async function createOrder({ customerId, items }) {
  if (!customerId || !Array.isArray(items) || items.length === 0) {
    const error = new Error("customerId and items are required");
    error.status = HTTP_STATUS.BAD_REQUEST;
    throw error;
  }

  return withTransaction(async (client) => {
    const enrichedItems = [];

    for (const item of items) {
      const product = await productsRepository.getProductByIdForUpdate(
          item.productId,
          client
      );

      if (!product) {
        const error = new Error(`Product ${item.productId} not found`);
        error.status = HTTP_STATUS.NOT_FOUND;
        throw error;
      }

      if (product.stock < item.quantity) {
        const error = new Error(
            `Insufficient stock for ${product.name}`
        );
        error.status = HTTP_STATUS.UNPROCESSABLE_ENTITY;
        throw error;
      }

      enrichedItems.push({
        productId: product.id,
        quantity: item.quantity,
        unitPrice: Number(product.price),
      });
    }

    for (const item of enrichedItems) {
      await productsRepository.decrementStock(
          item.productId,
          item.quantity,
          client
      );
    }

    const totalAmount = enrichedItems.reduce(
        (sum, item) => sum + item.unitPrice * item.quantity,
        0
    );

    return await ordersRepository.createOrder(
        {
          customerId,
          totalAmount: Number(totalAmount),
          items: enrichedItems,
        },
        client
    );

  });
}

async function chargeOrder({ orderId, idempotencyKey }) {
  if (idempotencyKey) {
    const cached = await redis.get(`idem:${idempotencyKey}`);
    if (cached) {
      return JSON.parse(cached);
    }
  }

  const result = await withTransaction(async (client) => {
    const order = await ordersRepository.getOrderByIdForUpdate(orderId, client);
    if (!order) {
      const error = new Error("Order not found");
      error.status = HTTP_STATUS.NOT_FOUND;
      throw error;
    }

    if (order.status !== "PENDING") {
      const error = new Error("Only pending orders can be charged");
      error.status = HTTP_STATUS.CONFLICT;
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
    }, client);

    const updatedOrder = await ordersRepository.markOrderAsPaid(order.id, client);
    return { order: updatedOrder, payment };
  });

  await paymentsRepository.createWebhookEvent({
    providerEventId: result.payment.providerTxnId,
    orderId,
    eventType: "payment_succeeded",
    payload: { chargedAmount: result.payment.amount },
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
}
async function processPaymentWebhook({
  providerEventId,
  orderId,
  eventType,
  payload,
}) {
  await paymentsRepository.createWebhookEvent({
    providerEventId,
    orderId,
    eventType,
    payload,
  });

  if (eventType === "payment_succeeded") {
    await ordersRepository.markOrderAsPaid(orderId);
  }

  return { accepted: true };
}

async function getOrderById(orderId) {
  const order = await ordersRepository.getOrderWithDetails(orderId);
  if (!order) {
    const error = new Error("Order not found");
    error.status = HTTP_STATUS.NOT_FOUND;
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
