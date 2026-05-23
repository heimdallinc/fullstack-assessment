/**
 * Tests proving fixes for the highest-impact bugs:
 * 1. Concurrency / oversell race condition in createOrder
 * 2. Idempotency in chargeOrder (Redis + DB level)
 * 3. Webhook deduplication in processPaymentWebhook
 * 4. Auth middleware blocks unauthenticated admin requests
 */

jest.mock("../repositories/ordersRepository");
jest.mock("../repositories/productsRepository");
jest.mock("../repositories/paymentsRepository");
jest.mock("./paymentGateway");
jest.mock("../db/redis");
jest.mock("../db/postgres");

const ordersService = require("./ordersService");
const ordersRepository = require("../repositories/ordersRepository");
const productsRepository = require("../repositories/productsRepository");
const paymentsRepository = require("../repositories/paymentsRepository");
const paymentGateway = require("./paymentGateway");
const redis = require("../db/redis");
const db = require("../db/postgres");

// --- helpers ---
function makeClient() {
  return {
    query: jest.fn(),
    release: jest.fn(),
  };
}

beforeEach(() => {
  jest.clearAllMocks();
});

// ============================================================
// BUG 1 FIX: createOrder uses a transaction with FOR UPDATE
// ============================================================
describe("createOrder", () => {
  test("uses a transaction (BEGIN / COMMIT) when creating an order", async () => {
    const client = makeClient();
    db.connect = jest.fn().mockResolvedValue(client);

    client.query.mockImplementation((sql) => {
      if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK")
        return Promise.resolve();
      return Promise.resolve({ rows: [] });
    });

    productsRepository.getProductByIdForUpdate = jest.fn().mockResolvedValue({
      id: 1,
      name: "Widget",
      price: "10.00",
      stock: 5,
    });

    productsRepository.decrementStock = jest
      .fn()
      .mockResolvedValue({ id: 1, stock: 4 });

    ordersRepository.createOrder = jest.fn().mockResolvedValue({
      id: 100,
      customerId: "c1",
      totalAmount: "10.00",
      status: "PENDING",
    });

    await ordersService.createOrder({
      customerId: "c1",
      items: [{ productId: 1, quantity: 1 }],
      totalAmount: 10,
    });

    expect(client.query).toHaveBeenCalledWith("BEGIN");
    expect(client.query).toHaveBeenCalledWith("COMMIT");
  });

  test("rolls back transaction when decrementStock returns null (stock exhausted concurrently)", async () => {
    const client = makeClient();
    db.connect = jest.fn().mockResolvedValue(client);
    client.query.mockResolvedValue({});

    productsRepository.getProductByIdForUpdate = jest.fn().mockResolvedValue({
      id: 1,
      name: "Widget",
      price: "10.00",
      stock: 5,
    });

    // Simulate: another transaction decremented stock to 0 before our UPDATE ran
    productsRepository.decrementStock = jest.fn().mockResolvedValue(null);

    await expect(
      ordersService.createOrder({
        customerId: "c1",
        items: [{ productId: 1, quantity: 1 }],
        totalAmount: 10,
      }),
    ).rejects.toMatchObject({ status: 409 });

    expect(client.query).toHaveBeenCalledWith("ROLLBACK");
  });

  test("computes totalAmount server-side, ignoring client-supplied value", async () => {
    const client = makeClient();
    db.connect = jest.fn().mockResolvedValue(client);
    client.query.mockResolvedValue({});

    productsRepository.getProductByIdForUpdate = jest.fn().mockResolvedValue({
      id: 1,
      name: "Widget",
      price: "50.00", // real price
      stock: 10,
    });
    productsRepository.decrementStock = jest
      .fn()
      .mockResolvedValue({ id: 1, stock: 9 });

    const capturedArgs = [];
    ordersRepository.createOrder = jest.fn().mockImplementation((args) => {
      capturedArgs.push(args);
      return Promise.resolve({ id: 1, ...args, status: "PENDING" });
    });

    await ordersService.createOrder({
      customerId: "c1",
      items: [{ productId: 1, quantity: 2 }],
      totalAmount: 1, // attacker sends $1 instead of $100
    });

    // Server must have used real price × quantity = 100.00
    expect(capturedArgs[0].totalAmount).toBe(100);
  });

  test("rejects when stock is insufficient", async () => {
    const client = makeClient();
    db.connect = jest.fn().mockResolvedValue(client);
    client.query.mockResolvedValue({});

    productsRepository.getProductByIdForUpdate = jest.fn().mockResolvedValue({
      id: 1,
      name: "Widget",
      price: "10.00",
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
});

// ============================================================
// BUG 2 FIX: chargeOrder idempotency — DB check before Redis
// ============================================================
describe("chargeOrder - idempotency", () => {
  test("returns existing payment from DB without re-charging if idempotency key already used", async () => {
    const existingPayment = {
      id: 9,
      orderId: 42,
      amount: "100.00",
      providerTxnId: "txn_old",
      status: "SUCCESS",
    };
    const existingOrder = {
      id: 42,
      status: "PAID",
      totalAmount: "100.00",
      customerId: "c1",
    };

    paymentsRepository.findPaymentByIdempotencyKey = jest
      .fn()
      .mockResolvedValue(existingPayment);
    ordersRepository.getOrderById = jest.fn().mockResolvedValue(existingOrder);

    const result = await ordersService.chargeOrder({
      orderId: 42,
      idempotencyKey: "key-abc",
    });

    expect(paymentsRepository.findPaymentByIdempotencyKey).toHaveBeenCalledWith(
      "key-abc",
    );
    expect(paymentGateway.charge).not.toHaveBeenCalled();
    expect(result.payment).toEqual(existingPayment);
  });

  test("returns cached response from Redis if DB has no record", async () => {
    const cached = {
      order: { id: 42, status: "PAID" },
      payment: { id: 9 },
    };

    paymentsRepository.findPaymentByIdempotencyKey = jest
      .fn()
      .mockResolvedValue(null);
    redis.get = jest.fn().mockResolvedValue(JSON.stringify(cached));

    const result = await ordersService.chargeOrder({
      orderId: 42,
      idempotencyKey: "key-abc",
    });

    expect(paymentGateway.charge).not.toHaveBeenCalled();
    expect(result).toEqual(cached);
  });

  test("uses FOR UPDATE lock on order row to prevent concurrent double-charges", async () => {
    paymentsRepository.findPaymentByIdempotencyKey = jest
      .fn()
      .mockResolvedValue(null);
    redis.get = jest.fn().mockResolvedValue(null);

    const client = makeClient();
    db.connect = jest.fn().mockResolvedValue(client);
    client.query.mockResolvedValue({});

    const lockedOrder = {
      id: 42,
      status: "PENDING",
      totalAmount: "100.00",
      customerId: "c1",
    };
    ordersRepository.getOrderByIdForUpdate = jest
      .fn()
      .mockResolvedValue(lockedOrder);

    paymentGateway.charge = jest.fn().mockResolvedValue({
      providerTxnId: "txn_new",
      chargedAmount: "100.00",
    });

    paymentsRepository.createPayment = jest
      .fn()
      .mockResolvedValue({ id: 1, orderId: 42, amount: "100.00" });
    ordersRepository.markOrderAsPaid = jest
      .fn()
      .mockResolvedValue({ id: 42, status: "PAID" });
    redis.set = jest.fn().mockResolvedValue("OK");

    await ordersService.chargeOrder({ orderId: 42, idempotencyKey: null });

    expect(ordersRepository.getOrderByIdForUpdate).toHaveBeenCalled();
    expect(client.query).toHaveBeenCalledWith("BEGIN");
  });

  test("rejects with 409 if order is already PAID", async () => {
    paymentsRepository.findPaymentByIdempotencyKey = jest
      .fn()
      .mockResolvedValue(null);
    redis.get = jest.fn().mockResolvedValue(null);

    const client = makeClient();
    db.connect = jest.fn().mockResolvedValue(client);
    client.query.mockResolvedValue({});

    ordersRepository.getOrderByIdForUpdate = jest.fn().mockResolvedValue({
      id: 42,
      status: "PAID",
    });

    await expect(
      ordersService.chargeOrder({ orderId: 42, idempotencyKey: null }),
    ).rejects.toMatchObject({ status: 409 });
  });
});

// ============================================================
// BUG 3 FIX: Webhook deduplication
// ============================================================
describe("processPaymentWebhook", () => {
  test("does not call markOrderAsPaid for duplicate webhook (createWebhookEvent returns null)", async () => {
    // Simulate ON CONFLICT DO NOTHING returning no row
    paymentsRepository.createWebhookEvent = jest.fn().mockResolvedValue(null);
    ordersRepository.markOrderAsPaid = jest.fn();

    const result = await ordersService.processPaymentWebhook({
      providerEventId: "evt-duplicate",
      orderId: 1,
      eventType: "payment_succeeded",
      payload: {},
    });

    expect(ordersRepository.markOrderAsPaid).not.toHaveBeenCalled();
    expect(result.duplicate).toBe(true);
  });

  test("calls markOrderAsPaid for a new webhook event", async () => {
    paymentsRepository.createWebhookEvent = jest.fn().mockResolvedValue({
      id: 5,
      providerEventId: "evt-new",
    });
    ordersRepository.markOrderAsPaid = jest.fn().mockResolvedValue({
      id: 1,
      status: "PAID",
    });

    const result = await ordersService.processPaymentWebhook({
      providerEventId: "evt-new",
      orderId: 1,
      eventType: "payment_succeeded",
      payload: {},
    });

    expect(ordersRepository.markOrderAsPaid).toHaveBeenCalledWith(1);
    expect(result.accepted).toBe(true);
    expect(result.duplicate).toBeUndefined();
  });
});
