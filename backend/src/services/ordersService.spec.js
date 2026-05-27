const db = require("../db/postgres");
const redis = require("../db/redis");
const ordersService = require("./ordersService");
const productsRepository = require("../repositories/productsRepository");
const paymentGateway = require("../services/paymentGateway");

paymentGateway.charge = async ({ orderId, amount }) => {
  return {
    chargedAmount: amount,
    providerTxnId: `txn_${orderId}`,
  };
};

function uniqueSku() {
  return `TST-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

async function makeProduct({ stock, price = 10.0 }) {
  return productsRepository.createProduct({
    sku: uniqueSku(),
    name: "Test Product",
    description: "",
    price,
    stock,
  });
}

afterAll(async () => {
  await db.end();
  redis.disconnect();
});

describe("createOrder — concurrency", () => {
  it("does not oversell when many orders race for the last unit", async () => {
    const product = await makeProduct({ stock: 1 });

    const attempts = Array.from({ length: 8 }, () =>
      ordersService
        .createOrder({
          customerId: "c1",
          items: [{ productId: product.id, quantity: 1 }],
        })
        .then(() => "ok")
        .catch((e) => e.status || "err"),
    );

    const results = await Promise.all(attempts);

    const successes = results.filter((r) => r === "ok").length;

    expect(successes).toBe(1);

    const after = await productsRepository.getProductById(product.id);
    expect(after.stock).toBe(0);
  });

  it("computes the total server-side and ignores any client value", async () => {
    const product = await makeProduct({ stock: 10, price: 25.0 });

    const order = await ordersService.createOrder({
      customerId: "c1",
      items: [{ productId: product.id, quantity: 2 }],
      totalAmount: 0.01,
    });

    expect(Number(order.totalAmount)).toBe(50.0);
  });

  it("rejects an order whose quantity exceeds stock", async () => {
    const product = await makeProduct({ stock: 2 });

    await expect(
      ordersService.createOrder({
        customerId: "c1",
        items: [{ productId: product.id, quantity: 5 }],
      }),
    ).rejects.toMatchObject({ status: 409 });

    const after = await productsRepository.getProductById(product.id);
    expect(after.stock).toBe(2);
  });
});

describe("chargeOrder — idempotency", () => {
  it("charges only once for the same idempotency key under concurrency", async () => {
    const product = await makeProduct({ stock: 5 });

    const order = await ordersService.createOrder({
      customerId: "c1",
      items: [{ productId: product.id, quantity: 1 }],
    });

    const key = `idem-${Date.now()}-${Math.random()}`;

    const calls = Array.from({ length: 5 }, () =>
      ordersService
        .chargeOrder({ orderId: order.id, idempotencyKey: key })
        .then((r) => r?.payment?.id)
        .catch(() => null),
    );

    const results = await Promise.all(calls);

    const paymentIds = results.filter(Boolean);

    // all successful responses must return same payment id
    expect(new Set(paymentIds).size).toBe(1);

    const { rows } = await db.query(
      "SELECT COUNT(*)::int AS n FROM payments WHERE order_id = $1",
      [order.id],
    );

    expect(rows[0].n).toBe(1);
  });

  it("refuses to charge an order that is not PENDING", async () => {
    const product = await makeProduct({ stock: 5 });

    const order = await ordersService.createOrder({
      customerId: "c1",
      items: [{ productId: product.id, quantity: 1 }],
    });

    await ordersService.chargeOrder({ orderId: order.id });

    await expect(
      ordersService.chargeOrder({ orderId: order.id }),
    ).rejects.toMatchObject({ status: 409 });
  });
});

describe("processPaymentWebhook — dedup", () => {
  it("processes a duplicate provider event only once", async () => {
    const product = await makeProduct({ stock: 5 });

    const order = await ordersService.createOrder({
      customerId: "c1",
      items: [{ productId: product.id, quantity: 1 }],
    });

    const providerEventId = `evt-${Date.now()}-${Math.random()}`;

    const payload = {
      providerEventId,
      orderId: order.id,
      eventType: "payment_succeeded",
      payload: {},
    };

    await ordersService.processPaymentWebhook(payload);
    await ordersService.processPaymentWebhook(payload);

    const { rows } = await db.query(
      "SELECT COUNT(*)::int AS n FROM payment_events WHERE provider_event_id = $1",
      [providerEventId],
    );

    expect(rows[0].n).toBe(1);
  });
});