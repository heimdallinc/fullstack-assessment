// const ordersRepository = require("../repositories/ordersRepository");
// const productsRepository = require("../repositories/productsRepository");
// const paymentsRepository = require("../repositories/paymentsRepository");
// const paymentGateway = require("./paymentGateway");
// const redis = require("../db/redis");
// const db = require("../db/postgres");

// async function withTransaction(callback) {
//   const client = await db.connect();
//   try {
//     await client.query("BEGIN");
//     const result = await callback(client);
//     await client.query("COMMIT");
//     return result;
//   } catch (err) {
//     await client.query("ROLLBACK");
//     throw err;
//   } finally {
//     client.release();
//   }
// }

// async function createOrder({ customerId, items, totalAmount }) {
//   if (!customerId || !Array.isArray(items) || items.length === 0) {
//     const error = new Error("customerId and items are required");
//     error.status = 400;
//     throw error;
//   }

//   const enrichedItems = [];
//   for (const item of items) {
//     const product = await productsRepository.getProductById(item.productId);
//     if (!product) {
//       const error = new Error(`Product ${item.productId} not found`);
//       error.status = 404;
//       throw error;
//     }
//     if (product.stock < item.quantity) {
//       const error = new Error(`Insufficient stock for ${product.name}`);
//       error.status = 409;
//       throw error;
//     }
//     enrichedItems.push({
//       productId: product.id,
//       quantity: item.quantity,
//       unitPrice: Number(product.price),
//     });
//   }

//   for (const item of enrichedItems) {
//     await productsRepository.decrementStock(
//       item.productId,
//       item.quantity,
//       db,
//     );
//   }

//   const order = await ordersRepository.createOrder({
//     customerId,
//     totalAmount: Number(totalAmount),
//     items: enrichedItems,
//   });

//   return order;
// }

// async function chargeOrder({ orderId, idempotencyKey }) {
//   if (idempotencyKey) {
//     const cached = await redis.get(`idem:${idempotencyKey}`);
//     if (cached) {
//       return JSON.parse(cached);
//     }
//   }

//   const order = await ordersRepository.getOrderById(orderId);
//   if (!order) {
//     const error = new Error("Order not found");
//     error.status = 404;
//     throw error;
//   }

//   if (order.status !== "PENDING") {
//     const error = new Error("Only pending orders can be charged");
//     error.status = 409;
//     throw error;
//   }

//   const gatewayResponse = await paymentGateway.charge({
//     orderId: order.id,
//     amount: order.totalAmount,
//   });

//   const payment = await paymentsRepository.createPayment({
//     orderId: order.id,
//     amount: gatewayResponse.chargedAmount,
//     providerTxnId: gatewayResponse.providerTxnId,
//     status: "SUCCESS",
//     idempotencyKey,
//   });

//   const updatedOrder = await ordersRepository.markOrderAsPaid(order.id);

//   if (idempotencyKey) {
//     await redis.set(
//       `idem:${idempotencyKey}`,
//       JSON.stringify({ order: updatedOrder, payment }),
//       "EX",
//       3600,
//     );
//   }

//   return { order: updatedOrder, payment };
// }

// async function processPaymentWebhook({
//   providerEventId,
//   orderId,
//   eventType,
//   payload,
// }) {
//   await paymentsRepository.createWebhookEvent({
//     providerEventId,
//     orderId,
//     eventType,
//     payload,
//   });

//   if (eventType === "payment_succeeded") {
//     await ordersRepository.markOrderAsPaid(orderId);
//   }

//   return { accepted: true };
// }

// async function getOrderById(orderId) {
//   const order = await ordersRepository.getOrderWithDetails(orderId);
//   if (!order) {
//     const error = new Error("Order not found");
//     error.status = 404;
//     throw error;
//   }
//   return order;
// }

// async function listOrders(params) {
//   return ordersRepository.listOrders(params);
// }

// module.exports = {
//   createOrder,
//   chargeOrder,
//   processPaymentWebhook,
//   getOrderById,
//   listOrders,
// };


const db = require("../db/postgres");
const redis = require("../db/redis");
const ordersRepository = require("../repositories/ordersRepository");
const productsRepository = require("../repositories/productsRepository");
const paymentsRepository = require("../repositories/paymentsRepository");
// const paymentGateway = require("../integrations/paymentGateway");
const paymentGateway = require("./paymentGateway");

async function withTransaction(callback) {
  const client = await db.connect();

  try {
    await client.query("BEGIN");

    const result = await callback(client);

    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/* ======================
   CREATE ORDER
====================== */
async function createOrder({ customerId, items, totalAmount }) {

  return withTransaction(async (client) => {
    const enrichedItems = [];

    for (const item of items) {
      const product = await productsRepository.getProductById(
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
          `Insufficient stock for product ${product.name}`,
        );
        error.status = 409;
        throw error;
      }

      enrichedItems.push({
        productId: product.id,
        quantity: item.quantity,
        unitPrice: Number(product.price),
      });
    }

    // decrement stock
    for (const item of enrichedItems) {
      await productsRepository.decrementStock(
        item.productId,
        item.quantity,
        client,
      );
    }

    // calculate amount if missing
    const computedTotal =
      totalAmount ??
      enrichedItems.reduce(
        (sum, item) => sum + item.quantity * item.unitPrice,
        0,
      );

    return ordersRepository.createOrder(
      {
        customerId,
        totalAmount: computedTotal,
        items: enrichedItems,
      },
      client,
    );
  });
}

/* ======================
   CHARGE ORDER
====================== */
async function chargeOrder({ orderId, idempotencyKey }) {
  // check redis cache
  if (idempotencyKey) {
    const cached = await redis.get(`idem:${idempotencyKey}`);

    if (cached) {
      return JSON.parse(cached);
    }
  }

  return withTransaction(async (client) => {
    const order = await ordersRepository.getOrderById(orderId, client);

    if (!order) {
      const error = new Error("Order not found");
      error.status = 404;
      throw error;
    }

    if (order.status !== "PENDING") {
      const error = new Error(
        "Only pending orders can be charged",
      );
      error.status = 409;
      throw error;
    }

    // external payment gateway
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

    const updatedOrder =
      await ordersRepository.markOrderAsPaid(
        order.id,
        client,
      );

    const response = {
      order: updatedOrder,
      payment,
    };

    // cache successful payment
    if (idempotencyKey) {
      await redis.set(
        `idem:${idempotencyKey}`,
        JSON.stringify(response),
        "EX",
        3600,
      );
    }

    return response;
  });
}

/* ======================
   WEBHOOK HANDLER
====================== */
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
    // prevent duplicate webhook processing
    const existing =
      await paymentsRepository.findWebhookByEventId(
        providerEventId,
        client,
      );

    if (existing) {
      return { accepted: true, duplicate: true };
    }

    await paymentsRepository.createWebhookEvent(
      {
        providerEventId,
        orderId,
        eventType,
        payload,
      },
      client,
    );

    if (eventType === "payment_succeeded") {
      await ordersRepository.markOrderAsPaid(
        orderId,
        client,
      );
    }

    if (eventType === "payment_failed") {
      await ordersRepository.markOrderAsFailed(
        orderId,
        client,
      );
    }

    return { accepted: true };
  });
}

/* ======================
   GET ORDER
====================== */
async function getOrderById(orderId) {
  const order =
    await ordersRepository.getOrderWithDetails(orderId);

  if (!order) {
    const error = new Error("Order not found");
    error.status = 404;
    throw error;
  }

  return order;
}

/* ======================
   LIST ORDERS
====================== */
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
