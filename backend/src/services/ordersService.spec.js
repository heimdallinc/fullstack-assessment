/**
 * Unit tests for ordersService - concurrency, idempotency, webhook deduplication.
 *
 * These tests mock all external dependencies (DB, Redis, payment gateway) so
 * they run without a live Postgres or Redis instance.
 */

jest.mock("../db/redis", () => ({
  get: jest.fn(),
  set: jest.fn(),
  del: jest.fn(),
  on: jest.fn(),
}));
jest.mock("../db/postgres", () => ({
  connect: jest.fn(),
  query: jest.fn(),
}));
jest.mock("../repositories/ordersRepository");
jest.mock("../repositories/productsRepository");
jest.mock("../repositories/paymentsRepository");
jest.mock("./paymentGateway");

const redis = require("../db/redis");
const db = require("../db/postgres");
const ordersRepository = require("../repositories/ordersRepository");
const productsRepository = require("../repositories/productsRepository");
const paymentsRepository = require("../repositories/paymentsRepository");
const paymentGateway = require("./paymentGateway");
const ordersService = require("./ordersService");

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeClient() {
  return { query: jest.fn().mockResolvedValue({ rows: [] }) };
}

function setupDbConnect(client) {
  db.connect = jest.fn().mockResolvedValue({
    ...client,
    release: jest.fn(),
  });
}

// ---------------------------------------------------------------------------
// createOrder
// ---------------------------------------------------------------------------

describe("createOrder", () => {
  const product = { id: 1, name: "Widget", price: "10.00", stock: 5 };
  const item = { productId: 1, quantity: 2 };
  const createdOrder = {
    id: 42,
    customerId: "c1",
    totalAmount: 20,
    status: "PENDING",
  };

  let client;

  beforeEach(() => {
    jest.clearAllMocks();
    client = makeClient();
    setupDbConnect(client);
    productsRepository.getProductByIdForUpdate.mockResolvedValue(product);
    productsRepository.decrementStock.mockResolvedValue({ id: 1, stock: 3 });
    ordersRepository.createOrder.mockResolvedValue(createdOrder);
  });

  it("uses a transaction (BEGIN/COMMIT)", async () => {
    await ordersService.createOrder({
      customerId: "c1",
      items: [item],
      totalAmount: 20,
    });
    const calls = client.query.mock.calls.map((c) => c[0]);
    expect(calls).toContain("BEGIN");
    expect(calls).toContain("COMMIT");
  });

  it("locks product rows with getProductByIdForUpdate (not getProductById)", async () => {
    await ordersService.createOrder({
      customerId: "c1",
      items: [item],
      totalAmount: 20,
    });
    expect(productsRepository.getProductByIdForUpdate).toHaveBeenCalledWith(
      1,
      expect.anything(),
    );
  });

  it("rejects when stock is insufficient", async () => {
    productsRepository.getProductByIdForUpdate.mockResolvedValue({
      ...product,
      stock: 1,
    });
    await expect(
      ordersService.createOrder({
        customerId: "c1",
        items: [{ productId: 1, quantity: 5 }],
        totalAmount: 50,
      }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it("rolls back and rejects when decrementStock returns null (race to zero)", async () => {
    productsRepository.decrementStock.mockResolvedValue(null);
    await expect(
      ordersService.createOrder({
        customerId: "c1",
        items: [item],
        totalAmount: 20,
      }),
    ).rejects.toMatchObject({ status: 409 });
    const calls = client.query.mock.calls.map((c) => c[0]);
    expect(calls).toContain("ROLLBACK");
  });

  it("ignores client-supplied totalAmount and uses server-calculated value", async () => {
    await ordersService.createOrder({
      customerId: "c1",
      items: [item],
      totalAmount: 9999, // wrong client value
    });
    // Server should calculate 10.00 * 2 = 20
    expect(ordersRepository.createOrder).toHaveBeenCalledWith(
      expect.objectContaining({ totalAmount: 20 }),
      expect.anything(),
    );
  });
});

// ---------------------------------------------------------------------------
// chargeOrder
// ---------------------------------------------------------------------------

describe("chargeOrder", () => {
  const pendingOrder = {
    id: 1,
    status: "PENDING",
    totalAmount: "99.99",
  };
  const paidOrder = { ...pendingOrder, status: "PAID" };
  const payment = { id: 10, amount: "99.99", providerTxnId: "txn_1" };
  const gatewayResult = { chargedAmount: "99.99", providerTxnId: "txn_1" };

  let client;

  beforeEach(() => {
    jest.clearAllMocks();
    client = makeClient();
    setupDbConnect(client);
    redis.get = jest.fn().mockResolvedValue(null);
    redis.set = jest.fn().mockResolvedValue("OK");
    redis.del = jest.fn().mockResolvedValue(1);
    ordersRepository.getOrderByIdForUpdate = jest
      .fn()
      .mockResolvedValue(pendingOrder);
    ordersRepository.markOrderAsPaid = jest.fn().mockResolvedValue(paidOrder);
    paymentsRepository.createPayment = jest.fn().mockResolvedValue(payment);
    paymentGateway.charge = jest.fn().mockResolvedValue(gatewayResult);
  });

  it("uses a transaction with row-level lock (getOrderByIdForUpdate)", async () => {
    await ordersService.chargeOrder({ orderId: 1 });
    expect(ordersRepository.getOrderByIdForUpdate).toHaveBeenCalledWith(
      1,
      expect.anything(),
    );
    const calls = client.query.mock.calls.map((c) => c[0]);
    expect(calls).toContain("BEGIN");
    expect(calls).toContain("COMMIT");
  });

  it("returns cached result when idempotency key already processed", async () => {
    const cached = { order: paidOrder, payment };
    redis.get.mockResolvedValue(JSON.stringify(cached));

    const result = await ordersService.chargeOrder({
      orderId: 1,
      idempotencyKey: "key-abc",
    });

    expect(result).toEqual(cached);
    expect(paymentGateway.charge).not.toHaveBeenCalled();
  });

  it("claims idempotency key atomically with SET NX before processing", async () => {
    redis.get.mockResolvedValue(null);
    redis.set
      .mockResolvedValueOnce("OK") // NX claim
      .mockResolvedValue("OK"); // final store

    await ordersService.chargeOrder({ orderId: 1, idempotencyKey: "key-xyz" });

    // First call must use NX
    const [firstKey, firstVal, , , nx] = redis.set.mock.calls[0];
    expect(firstKey).toBe("idem:key-xyz");
    expect(firstVal).toBe("IN_PROGRESS");
    expect(nx).toBe("NX");
  });

  it("rejects with 409 when another request holds the idempotency key", async () => {
    redis.get.mockResolvedValue(null);
    redis.set.mockResolvedValueOnce(null); // NX returns null = already held

    await expect(
      ordersService.chargeOrder({ orderId: 1, idempotencyKey: "key-held" }),
    ).rejects.toMatchObject({ status: 409 });

    expect(paymentGateway.charge).not.toHaveBeenCalled();
  });

  it("rejects non-PENDING orders with 409", async () => {
    ordersRepository.getOrderByIdForUpdate.mockResolvedValue({
      ...pendingOrder,
      status: "PAID",
    });

    await expect(
      ordersService.chargeOrder({ orderId: 1 }),
    ).rejects.toMatchObject({ status: 409 });
  });
});

// ---------------------------------------------------------------------------
// processPaymentWebhook
// ---------------------------------------------------------------------------

describe("processPaymentWebhook", () => {
  const webhookEvent = {
    id: 5,
    providerEventId: "evt-001",
    orderId: 1,
    eventType: "payment_succeeded",
    payload: {},
  };

  beforeEach(() => {
    jest.clearAllMocks();
    ordersRepository.markOrderAsPaidIfPending = jest.fn().mockResolvedValue({});
  });

  it("processes a new webhook event and marks order as paid", async () => {
    paymentsRepository.createWebhookEvent.mockResolvedValue(webhookEvent);

    const result = await ordersService.processPaymentWebhook({
      providerEventId: "evt-001",
      orderId: 1,
      eventType: "payment_succeeded",
      payload: {},
    });

    expect(result).toEqual({ accepted: true });
    expect(ordersRepository.markOrderAsPaidIfPending).toHaveBeenCalledWith(1);
  });

  it("returns duplicate:true and does NOT re-mark order when event already exists", async () => {
    // ON CONFLICT DO NOTHING → returns null (no row)
    paymentsRepository.createWebhookEvent.mockResolvedValue(null);

    const result = await ordersService.processPaymentWebhook({
      providerEventId: "evt-001",
      orderId: 1,
      eventType: "payment_succeeded",
      payload: {},
    });

    expect(result).toEqual({ accepted: true, duplicate: true });
    expect(ordersRepository.markOrderAsPaidIfPending).not.toHaveBeenCalled();
  });

  it("does not call markOrderAsPaidIfPending for non-payment events", async () => {
    paymentsRepository.createWebhookEvent.mockResolvedValue({
      ...webhookEvent,
      eventType: "payment_failed",
    });

    await ordersService.processPaymentWebhook({
      providerEventId: "evt-002",
      orderId: 1,
      eventType: "payment_failed",
      payload: {},
    });

    expect(ordersRepository.markOrderAsPaidIfPending).not.toHaveBeenCalled();
  });
});

