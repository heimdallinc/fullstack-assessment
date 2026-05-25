jest.mock("../../src/db/postgres", () => ({
  query: jest.fn(),
  connect: jest.fn(),
}));
jest.mock("../../src/db/redis", () => ({
  get: jest.fn().mockResolvedValue(null),
  set: jest.fn().mockResolvedValue("OK"),
}));
jest.mock("../../src/db/withTransaction", () => jest.fn());
jest.mock("../../src/repositories/ordersRepository", () => ({
  getOrderById: jest.fn(),
  getOrderByIdForUpdate: jest.fn(),
  getOrderWithDetails: jest.fn(),
  markOrderAsPaid: jest.fn(),
  createOrder: jest.fn(),
  listOrders: jest.fn(),
}));
jest.mock("../../src/repositories/productsRepository", () => ({
  getProductById: jest.fn(),
  getProductByIdForUpdate: jest.fn(),
  decrementStock: jest.fn(),
  listProducts: jest.fn(),
  createProduct: jest.fn(),
  updateProduct: jest.fn(),
}));
jest.mock("../../src/repositories/paymentsRepository", () => ({
  createPayment: jest.fn(),
  findPaymentByIdempotencyKey: jest.fn(),
  createWebhookEvent: jest.fn(),
}));
jest.mock("../../src/services/paymentGateway", () => ({
  charge: jest.fn(),
}));

const ordersService = require("../../src/services/ordersService");
const ordersRepository = require("../../src/repositories/ordersRepository");
const productsRepository = require("../../src/repositories/productsRepository");
const paymentsRepository = require("../../src/repositories/paymentsRepository");
const paymentGateway = require("../../src/services/paymentGateway");
const withTransaction = require("../../src/db/withTransaction");
const redis = require("../../src/db/redis");
const HTTP_STATUS = require("../../src/http/status");

describe("chargeOrder", () => {
  let mockClient;

  beforeEach(() => {
    jest.clearAllMocks();
    mockClient = {};
    withTransaction.mockImplementation((fn) => fn(mockClient));
    redis.get.mockResolvedValue(null);
  });

  test("Issue 6: uses getOrderByIdForUpdate (row lock) not getOrderById", async () => {
    ordersRepository.getOrderByIdForUpdate.mockResolvedValue({
      id: 1,
      status: "PENDING",
      totalAmount: 100,
    });
    paymentGateway.charge.mockResolvedValue({
      chargedAmount: 100,
      providerTxnId: "txn_1",
    });
    paymentsRepository.createPayment.mockResolvedValue({ id: 1, providerTxnId: "txn_1", amount: 100 });
    paymentsRepository.createWebhookEvent.mockResolvedValue({ id: 1 });
    ordersRepository.markOrderAsPaid.mockResolvedValue({ id: 1, status: "PAID" });

    await ordersService.chargeOrder({ orderId: 1 });

    expect(ordersRepository.getOrderByIdForUpdate).toHaveBeenCalledWith(
      1,
      mockClient
    );
    expect(ordersRepository.getOrderById).not.toHaveBeenCalled();
  });

  test("chargeOrder writes payment_succeeded event to payment_events after commit", async () => {
    ordersRepository.getOrderByIdForUpdate.mockResolvedValue({ id: 1, status: "PENDING", totalAmount: 100 });
    paymentGateway.charge.mockResolvedValue({ chargedAmount: 100, providerTxnId: "txn_abc" });
    paymentsRepository.createPayment.mockResolvedValue({ id: 1, providerTxnId: "txn_abc", amount: 100 });
    paymentsRepository.createWebhookEvent.mockResolvedValue({ id: 1 });
    ordersRepository.markOrderAsPaid.mockResolvedValue({ id: 1, status: "PAID" });

    await ordersService.chargeOrder({ orderId: 1 });

    expect(paymentsRepository.createWebhookEvent).toHaveBeenCalledWith({
      providerEventId: "txn_abc",
      orderId: 1,
      eventType: "payment_succeeded",
      payload: { chargedAmount: 100 },
    });
  });

  test("Issue 3: throws HTTP_STATUS.NOT_FOUND when order does not exist", async () => {
    ordersRepository.getOrderByIdForUpdate.mockResolvedValue(null);

    const err = await ordersService.chargeOrder({ orderId: 999 }).catch((e) => e);

    expect(err).toBeInstanceOf(Error);
    expect(err.status).toBe(HTTP_STATUS.NOT_FOUND);
  });

  test("Issue 3: throws HTTP_STATUS.CONFLICT when order is not PENDING", async () => {
    ordersRepository.getOrderByIdForUpdate.mockResolvedValue({
      id: 1,
      status: "PAID",
      totalAmount: 100,
    });

    const err = await ordersService.chargeOrder({ orderId: 1 }).catch((e) => e);

    expect(err).toBeInstanceOf(Error);
    expect(err.status).toBe(HTTP_STATUS.CONFLICT);
  });

  test("Issue 6: Redis cache write happens after withTransaction resolves (after COMMIT)", async () => {
    const callOrder = [];
    withTransaction.mockImplementation(async (fn) => {
      const result = await fn(mockClient);
      callOrder.push("committed");
      return result;
    });

    ordersRepository.getOrderByIdForUpdate.mockResolvedValue({
      id: 1,
      status: "PENDING",
      totalAmount: 100,
    });
    paymentGateway.charge.mockResolvedValue({
      chargedAmount: 100,
      providerTxnId: "txn_1",
    });
    paymentsRepository.createPayment.mockResolvedValue({ id: 1, providerTxnId: "txn_1", amount: 100 });
    ordersRepository.markOrderAsPaid.mockResolvedValue({ id: 1, status: "PAID" });
    paymentsRepository.createWebhookEvent.mockImplementation(() => {
      callOrder.push("event");
      return Promise.resolve({ id: 1 });
    });
    redis.set.mockImplementation(() => {
      callOrder.push("redis");
      return Promise.resolve("OK");
    });

    await ordersService.chargeOrder({ orderId: 1, idempotencyKey: "idem-1" });

    expect(callOrder).toEqual(["committed", "event", "redis"]);
  });

  test("Issue 6: returns cached result immediately when idempotency key exists", async () => {
    const cached = { order: { id: 1, status: "PAID" }, payment: { id: 1 } };
    redis.get.mockResolvedValue(JSON.stringify(cached));

    const result = await ordersService.chargeOrder({
      orderId: 1,
      idempotencyKey: "idem-1",
    });

    expect(result).toEqual(cached);
    expect(withTransaction).not.toHaveBeenCalled();
  });
});

describe("createOrder", () => {
  let mockClient;

  beforeEach(() => {
    jest.clearAllMocks();
    mockClient = {};
    withTransaction.mockImplementation((fn) => fn(mockClient));
  });

  test("Issue 7: calls getProductByIdForUpdate with transaction client (row lock)", async () => {
    productsRepository.getProductByIdForUpdate.mockResolvedValue({
      id: 1,
      name: "Widget",
      price: "10.00",
      stock: 5,
    });
    productsRepository.decrementStock.mockResolvedValue({ id: 1, stock: 4 });
    ordersRepository.createOrder.mockResolvedValue({ id: 1 });

    await ordersService.createOrder({
      customerId: "c1",
      items: [{ productId: 1, quantity: 1 }],
    });

    expect(productsRepository.getProductByIdForUpdate).toHaveBeenCalledWith(
      1,
      mockClient
    );
    expect(productsRepository.getProductById).not.toHaveBeenCalled();
  });

  test("Issue 8: totalAmount computed server-side from enrichedItems, ignores client value", async () => {
    productsRepository.getProductByIdForUpdate.mockResolvedValue({
      id: 1,
      name: "Widget",
      price: "25.00",
      stock: 5,
    });
    productsRepository.decrementStock.mockResolvedValue({ id: 1, stock: 3 });
    ordersRepository.createOrder.mockResolvedValue({ id: 1 });

    await ordersService.createOrder({
      customerId: "c1",
      items: [{ productId: 1, quantity: 2 }],
      totalAmount: 1, // attacker-supplied, must be ignored
    });

    const [{ totalAmount }] = ordersRepository.createOrder.mock.calls[0];
    expect(totalAmount).toBeCloseTo(50); // 25.00 * 2
    expect(totalAmount).not.toBe(1);
  });

  test("Issue 7: throws 422 when stock is insufficient", async () => {
    productsRepository.getProductByIdForUpdate.mockResolvedValue({
      id: 1,
      name: "Widget",
      price: "10.00",
      stock: 1,
    });

    const err = await ordersService
      .createOrder({ customerId: "c1", items: [{ productId: 1, quantity: 5 }] })
      .catch((e) => e);

    expect(err.status).toBe(HTTP_STATUS.UNPROCESSABLE_ENTITY);
  });

  test("Issue 7: throws 404 when product does not exist", async () => {
    productsRepository.getProductByIdForUpdate.mockResolvedValue(null);

    const err = await ordersService
      .createOrder({ customerId: "c1", items: [{ productId: 999, quantity: 1 }] })
      .catch((e) => e);

    expect(err.status).toBe(HTTP_STATUS.NOT_FOUND);
  });

  test("throws 400 when customerId is missing", async () => {
    const err = await ordersService
      .createOrder({ items: [{ productId: 1, quantity: 1 }] })
      .catch((e) => e);

    expect(err.status).toBe(HTTP_STATUS.BAD_REQUEST);
  });

  test("throws 400 when items array is empty", async () => {
    const err = await ordersService
      .createOrder({ customerId: "c1", items: [] })
      .catch((e) => e);

    expect(err.status).toBe(HTTP_STATUS.BAD_REQUEST);
  });
});

describe("processPaymentWebhook", () => {
  beforeEach(() => jest.clearAllMocks());

  test("records every incoming payment event regardless of type", async () => {
    paymentsRepository.createWebhookEvent.mockResolvedValue({ id: 1 });

    await ordersService.processPaymentWebhook({
      providerEventId: "evt_1",
      orderId: 1,
      eventType: "payment_failed",
      payload: {},
    });

    expect(paymentsRepository.createWebhookEvent).toHaveBeenCalledWith({
      providerEventId: "evt_1",
      orderId: 1,
      eventType: "payment_failed",
      payload: {},
    });
  });

  test("calls markOrderAsPaid on payment_succeeded", async () => {
    paymentsRepository.createWebhookEvent.mockResolvedValue({ id: 1 });
    ordersRepository.markOrderAsPaid.mockResolvedValue({ id: 1, status: "PAID" });

    await ordersService.processPaymentWebhook({
      providerEventId: "evt_2",
      orderId: 1,
      eventType: "payment_succeeded",
      payload: {},
    });

    expect(ordersRepository.markOrderAsPaid).toHaveBeenCalledWith(1);
  });

  test("does not call markOrderAsPaid for payment_failed events", async () => {
    paymentsRepository.createWebhookEvent.mockResolvedValue({ id: 1 });

    await ordersService.processPaymentWebhook({
      providerEventId: "evt_3",
      orderId: 1,
      eventType: "payment_failed",
      payload: {},
    });

    expect(ordersRepository.markOrderAsPaid).not.toHaveBeenCalled();
  });

  test("returns { accepted: true } for all event types", async () => {
    paymentsRepository.createWebhookEvent.mockResolvedValue({ id: 1 });

    const result = await ordersService.processPaymentWebhook({
      providerEventId: "evt_4",
      orderId: 1,
      eventType: "payment_failed",
      payload: {},
    });

    expect(result).toEqual({ accepted: true });
  });
});
