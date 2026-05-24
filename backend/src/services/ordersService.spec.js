const { createOrder, chargeOrder, processPaymentWebhook } = require("./ordersService");

// --- Mocks ---
jest.mock("../db/postgres");
jest.mock("../repositories/ordersRepository");
jest.mock("../repositories/productsRepository");
jest.mock("../repositories/paymentsRepository");
jest.mock("./paymentGateway");
jest.mock("../db/redis");

const db = require("../db/postgres");
const ordersRepository = require("../repositories/ordersRepository");
const productsRepository = require("../repositories/productsRepository");
const paymentsRepository = require("../repositories/paymentsRepository");
const paymentGateway = require("./paymentGateway");
const redis = require("../db/redis");

// Shared mock transaction client
let mockClient;

beforeEach(() => {
  jest.clearAllMocks();
  mockClient = {
    query: jest.fn().mockResolvedValue({ rows: [], rowCount: 0 }),
    release: jest.fn(),
  };
  db.connect.mockResolvedValue(mockClient);
});

// ---------------------------------------------------------------------------
// createOrder
// ---------------------------------------------------------------------------

describe("createOrder", () => {
  it("throws 400 when items array is empty", async () => {
    await expect(
      createOrder({ customerId: "c1", items: [] }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("throws 400 when customerId is missing", async () => {
    await expect(
      createOrder({ items: [{ productId: 1, quantity: 1 }] }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("throws 404 when a product does not exist", async () => {
    productsRepository.getProductByIdForUpdate.mockResolvedValue(null);

    await expect(
      createOrder({ customerId: "c1", items: [{ productId: 99, quantity: 1 }] }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("throws 409 when stock is insufficient", async () => {
    productsRepository.getProductByIdForUpdate.mockResolvedValue({
      id: 1,
      name: "Widget",
      price: "10.00",
      stock: 0,
    });

    await expect(
      createOrder({ customerId: "c1", items: [{ productId: 1, quantity: 1 }] }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it("computes totalAmount server-side from product prices", async () => {
    productsRepository.getProductByIdForUpdate.mockResolvedValue({
      id: 1,
      name: "Widget",
      price: "12.50",
      stock: 10,
    });
    productsRepository.decrementStock.mockResolvedValue({ id: 1, stock: 8 });
    ordersRepository.createOrder.mockResolvedValue({
      id: 42,
      customerId: "c1",
      totalAmount: "25.00",
      status: "PENDING",
    });

    await createOrder({
      customerId: "c1",
      items: [{ productId: 1, quantity: 2 }],
    });

    expect(ordersRepository.createOrder).toHaveBeenCalledWith(
      expect.objectContaining({ totalAmount: 25 }),
      mockClient,
    );
  });

  it("locks product rows and decrements stock within the transaction", async () => {
    productsRepository.getProductByIdForUpdate.mockResolvedValue({
      id: 1,
      name: "Widget",
      price: "5.00",
      stock: 3,
    });
    productsRepository.decrementStock.mockResolvedValue({ id: 1, stock: 2 });
    ordersRepository.createOrder.mockResolvedValue({ id: 1 });

    await createOrder({
      customerId: "c1",
      items: [{ productId: 1, quantity: 1 }],
    });

    // Both repo calls must receive the transaction client
    expect(productsRepository.getProductByIdForUpdate).toHaveBeenCalledWith(
      1,
      mockClient,
    );
    expect(productsRepository.decrementStock).toHaveBeenCalledWith(
      1,
      1,
      mockClient,
    );
    expect(ordersRepository.createOrder).toHaveBeenCalledWith(
      expect.any(Object),
      mockClient,
    );
  });

  it("rolls back the transaction when an error occurs mid-way", async () => {
    productsRepository.getProductByIdForUpdate
      .mockResolvedValueOnce({ id: 1, name: "A", price: "1.00", stock: 5 })
      .mockResolvedValueOnce(null); // second product missing
    productsRepository.decrementStock.mockResolvedValue({ id: 1, stock: 4 });

    await expect(
      createOrder({
        customerId: "c1",
        items: [
          { productId: 1, quantity: 1 },
          { productId: 2, quantity: 1 },
        ],
      }),
    ).rejects.toMatchObject({ status: 404 });

    const calls = mockClient.query.mock.calls.map((c) => c[0]);
    expect(calls).toContain("ROLLBACK");
    expect(calls).not.toContain("COMMIT");
  });
});

// ---------------------------------------------------------------------------
// chargeOrder
// ---------------------------------------------------------------------------

describe("chargeOrder", () => {
  it("returns the cached result when the idempotency key has already been used", async () => {
    const cached = { order: { id: 1, status: "PAID" }, payment: { id: 5 } };
    redis.get.mockResolvedValue(JSON.stringify(cached));

    const result = await chargeOrder({ orderId: 1, idempotencyKey: "key-abc" });

    expect(result).toEqual(cached);
    // Should not touch the database at all
    expect(ordersRepository.getOrderByIdForUpdate).not.toHaveBeenCalled();
    expect(paymentGateway.charge).not.toHaveBeenCalled();
  });

  it("throws 404 when the order does not exist", async () => {
    redis.get.mockResolvedValue(null);
    ordersRepository.getOrderByIdForUpdate.mockResolvedValue(null);

    await expect(chargeOrder({ orderId: 999 })).rejects.toMatchObject({
      status: 404,
    });
  });

  it("throws 409 and does NOT call the gateway when order is already PAID", async () => {
    redis.get.mockResolvedValue(null);
    ordersRepository.getOrderByIdForUpdate.mockResolvedValue({
      id: 1,
      status: "PAID",
      totalAmount: "50.00",
    });

    await expect(chargeOrder({ orderId: 1 })).rejects.toMatchObject({
      status: 409,
    });

    expect(paymentGateway.charge).not.toHaveBeenCalled();
  });

  it("charges through the gateway and persists payment + order update within the transaction", async () => {
    redis.get.mockResolvedValue(null);
    ordersRepository.getOrderByIdForUpdate.mockResolvedValue({
      id: 1,
      status: "PENDING",
      totalAmount: "30.00",
    });
    paymentGateway.charge.mockResolvedValue({
      providerTxnId: "txn_xyz",
      chargedAmount: 30.0,
    });
    paymentsRepository.createPayment.mockResolvedValue({ id: 7, orderId: 1 });
    ordersRepository.markOrderAsPaid.mockResolvedValue({
      id: 1,
      status: "PAID",
    });
    redis.set.mockResolvedValue("OK");

    const result = await chargeOrder({ orderId: 1, idempotencyKey: "idem-1" });

    expect(paymentGateway.charge).toHaveBeenCalledWith({
      orderId: 1,
      amount: "30.00",
    });
    expect(paymentsRepository.createPayment).toHaveBeenCalledWith(
      expect.objectContaining({ providerTxnId: "txn_xyz" }),
      mockClient,
    );
    expect(ordersRepository.markOrderAsPaid).toHaveBeenCalledWith(1, mockClient);
    expect(result.order).toMatchObject({ status: "PAID" });
  });

  it("stores the result in Redis after a successful charge", async () => {
    redis.get.mockResolvedValue(null);
    ordersRepository.getOrderByIdForUpdate.mockResolvedValue({
      id: 2,
      status: "PENDING",
      totalAmount: "20.00",
    });
    paymentGateway.charge.mockResolvedValue({
      providerTxnId: "txn_001",
      chargedAmount: 20.0,
    });
    paymentsRepository.createPayment.mockResolvedValue({ id: 1 });
    ordersRepository.markOrderAsPaid.mockResolvedValue({
      id: 2,
      status: "PAID",
    });
    redis.set.mockResolvedValue("OK");

    await chargeOrder({ orderId: 2, idempotencyKey: "idem-2" });

    expect(redis.set).toHaveBeenCalledWith(
      "idem:idem-2",
      expect.any(String),
      "EX",
      3600,
    );
  });
});

// ---------------------------------------------------------------------------
// processPaymentWebhook
// ---------------------------------------------------------------------------

describe("processPaymentWebhook", () => {
  it("returns duplicate:true and skips order update when event was already seen", async () => {
    paymentsRepository.createWebhookEvent.mockResolvedValue(null); // duplicate

    const result = await processPaymentWebhook({
      providerEventId: "evt_dup",
      orderId: 1,
      eventType: "payment_succeeded",
      payload: {},
    });

    expect(result).toMatchObject({ accepted: true, duplicate: true });
    expect(ordersRepository.markOrderAsPaid).not.toHaveBeenCalled();
  });

  it("marks order as paid for a new payment_succeeded event", async () => {
    paymentsRepository.createWebhookEvent.mockResolvedValue({ id: 10 });
    ordersRepository.markOrderAsPaid.mockResolvedValue({
      id: 1,
      status: "PAID",
    });

    const result = await processPaymentWebhook({
      providerEventId: "evt_new",
      orderId: 1,
      eventType: "payment_succeeded",
      payload: {},
    });

    expect(result).toMatchObject({ accepted: true });
    expect(result.duplicate).toBeUndefined();
    expect(ordersRepository.markOrderAsPaid).toHaveBeenCalledWith(1);
  });

  it("does NOT mark order as paid for unrecognised event types", async () => {
    paymentsRepository.createWebhookEvent.mockResolvedValue({ id: 11 });

    await processPaymentWebhook({
      providerEventId: "evt_refund",
      orderId: 1,
      eventType: "payment_refunded",
      payload: {},
    });

    expect(ordersRepository.markOrderAsPaid).not.toHaveBeenCalled();
  });
});
