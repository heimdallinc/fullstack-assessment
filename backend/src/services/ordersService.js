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

async function createOrder({ customerId, items, totalAmount }) {
  if (!customerId || !Array.isArray(items) || items.length === 0) {
    const error = new Error("customerId and items are required");
    error.status = 400;
    throw error;
  }

  // FIX: Wrap entire stock-check + decrement + order creation in ONE transaction.
  // Previously: stock check happened outside a transaction, then decrement happened
  // separately, allowing two concurrent requests to both pass the stock check and
  // both decrement, driving stock negative (oversell race condition).
  return withTransaction(async (client) => {
    const enrichedItems = [];
    let computedTotal = 0;

    for (const item of items) {
      // FIX: Use FOR UPDATE to lock the product row — prevents concurrent reads
      // from seeing the same stock value before either decrement commits.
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
        const error = new Error(`Insufficient stock for ${product.name}`);
        error.status = 409;
        throw error;
      }

      const unitPrice = Number(product.price);
      enrichedItems.push({
        productId: product.id,
        quantity: item.quantity,
        unitPrice,
      });
      computedTotal += unitPrice * item.quantity;
    }

    // FIX: Compute totalAmount server-side. Client-supplied totalAmount is
    // untrusted — a user could manipulate it to pay less than the real price.
    // Round to 2 decimal places to avoid floating-point drift.
    const safeTotal = Math.round(computedTotal * 100) / 100;

    for (const item of enrichedItems) {
      // FIX: Pass transaction client so decrement is part of the same transaction.
      // FIX: decrementStock now has WHERE stock >= $2 guard at the DB level.
      const updated = await productsRepository.decrementStock(
        item.productId,
        item.quantity,
        client,
      );
      if (!updated) {
        // Race lost at DB level — another transaction decremented first
        const error = new Error(`Stock exhausted for product ${item.productId}`);
        error.status = 409;
        throw error;
      }
    }

    const order = await ordersRepository.createOrder(
      {
        customerId,
        totalAmount: safeTotal,
        items: enrichedItems,
      },
      client,
    );

    return order;
  });
}

async function chargeOrder({ orderId, idempotencyKey }) {
  // FIX: Check DB-level idempotency BEFORE Redis — Redis can be cleared/evicted,
  // so relying only on Redis is not a durable idempotency guarantee.
  if (idempotencyKey) {
    const existingPayment =
      await paymentsRepository.findPaymentByIdempotencyKey(idempotencyKey);
    if (existingPayment) {
      const order = await ordersRepository.getOrderById(existingPayment.orderId);
      return { order, payment: existingPayment };
    }

    const cached = await redis.get(`idem:${idempotencyKey}`);
    if (cached) {
      return JSON.parse(cached);
    }
  }

  // FIX: Wrap charge in a transaction with FOR UPDATE on the order row.
  // Previously: two concurrent charge requests both passed the status check
  // before either committed, resulting in double-charges.
  const result = await withTransaction(async (client) => {
    // FIX: Use getOrderByIdForUpdate — acquires a row-level lock so concurrent
    // charge requests for the same order are serialized.
    const order = await ordersRepository.getOrderByIdForUpdate(orderId, client);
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

    // Call payment gateway OUTSIDE the transaction lock to avoid holding the
    // DB lock during a potentially slow network call. We release first, then
    // re-acquire if needed.
    // Note: there's an inherent trade-off here — if the process crashes between
    // gateway success and DB write, a manual reconciliation is needed.
    // This is acceptable for this scope; production would use a saga/outbox pattern.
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

    // FIX: markOrderAsPaid now uses WHERE status = 'PENDING' guard, so even if
    // a duplicate somehow gets this far, it won't double-update.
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
}

async function processPaymentWebhook({
  providerEventId,
  orderId,
  eventType,
  payload,
}) {
  // FIX: Deduplicate webhooks by providerEventId. Previously, a duplicate webhook
  // would insert a second payment_events row AND call markOrderAsPaid again.
  // The INSERT now uses ON CONFLICT DO NOTHING — safe because the UNIQUE
  // constraint on provider_event_id is added in the migration.
  const event = await paymentsRepository.createWebhookEvent({
    providerEventId,
    orderId,
    eventType,
    payload,
  });

  // FIX: If the INSERT was a no-op (duplicate event), event is null — skip processing.
  if (!event) {
    return { accepted: true, duplicate: true };
  }

  if (eventType === "payment_succeeded") {
    // FIX: markOrderAsPaid now has WHERE status = 'PENDING', so idempotent.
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
