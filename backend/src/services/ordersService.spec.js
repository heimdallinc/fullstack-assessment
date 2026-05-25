const ordersService = require("../services/ordersService");
const db = require("../db/postgres");
const redis = require("../db/redis");
const ordersRepository = require("../repositories/ordersRepository");
const productsRepository = require("../repositories/productsRepository");
const paymentsRepository = require("../repositories/paymentsRepository");
const paymentGateway = require("../services/paymentGateway");

jest.mock("../db/postgres");
jest.mock("../db/redis");
jest.mock("../repositories/ordersRepository");
jest.mock("../repositories/productsRepository");
jest.mock("../repositories/paymentsRepository");
jest.mock("../services/paymentGateway");

describe("ordersService", () => {
  let client;

  beforeEach(() => {
    jest.clearAllMocks();

    client = {};

    db.connect = jest.fn().mockResolvedValue(client);
    client.query = jest.fn();

    redis.get = jest.fn();
    redis.set = jest.fn();
  });

  describe("createOrder", () => {
    it("creates order with computed total when totalAmount is missing", async () => {
      productsRepository.getProductById.mockResolvedValue({
        id: 1,
        name: "Keyboard",
        price: 100,
        stock: 10,
      });

      productsRepository.decrementStock.mockResolvedValue(true);

      ordersRepository.createOrder.mockResolvedValue({
        id: 1,
        customerId: "c1",
        totalAmount: 200,
      });

      const result = await ordersService.createOrder({
        customerId: "c1",
        items: [{ productId: 1, quantity: 2 }],
      });

      expect(productsRepository.getProductById).toHaveBeenCalled();
      expect(productsRepository.decrementStock).toHaveBeenCalled();
      expect(ordersRepository.createOrder).toHaveBeenCalledWith(
        expect.objectContaining({
          customerId: "c1",
          totalAmount: 200,
        }),
        client
      );

      expect(result).toBeDefined();
    });

    it("throws 404 when product not found", async () => {
      productsRepository.getProductById.mockResolvedValue(null);

      await expect(
        ordersService.createOrder({
          customerId: "c1",
          items: [{ productId: 99, quantity: 1 }],
        })
      ).rejects.toMatchObject({
        status: 404,
      });
    });

    it("throws 409 when insufficient stock", async () => {
      productsRepository.getProductById.mockResolvedValue({
        id: 1,
        name: "Keyboard",
        price: 100,
        stock: 1,
      });

      await expect(
        ordersService.createOrder({
          customerId: "c1",
          items: [{ productId: 1, quantity: 5 }],
        })
      ).rejects.toMatchObject({
        status: 409,
      });
    });
  });

  describe("chargeOrder", () => {
    it("returns cached response if idempotency key exists", async () => {
      redis.get.mockResolvedValue(
        JSON.stringify({ cached: true })
      );

      const result = await ordersService.chargeOrder({
        orderId: 1,
        idempotencyKey: "abc",
      });

      expect(result).toEqual({ cached: true });
    });

    it("charges order and caches result", async () => {
      redis.get.mockResolvedValue(null);

      ordersRepository.getOrderById.mockResolvedValue({
        id: 1,
        status: "PENDING",
        totalAmount: 100,
      });

      paymentGateway.charge.mockResolvedValue({
        providerTxnId: "txn_1",
        chargedAmount: 100,
      });

      paymentsRepository.createPayment.mockResolvedValue({
        id: 1,
      });

      ordersRepository.markOrderAsPaid.mockResolvedValue({
        id: 1,
        status: "PAID",
      });

      const result = await ordersService.chargeOrder({
        orderId: 1,
        idempotencyKey: "abc",
      });

      expect(paymentGateway.charge).toHaveBeenCalled();
      expect(redis.set).toHaveBeenCalled();
      expect(result.order.status).toBe("PAID");
    });

    it("throws 409 if order already paid", async () => {
      redis.get.mockResolvedValue(null);

      ordersRepository.getOrderById.mockResolvedValue({
        id: 1,
        status: "PAID",
      });

      await expect(
        ordersService.chargeOrder({
          orderId: 1,
        })
      ).rejects.toMatchObject({
        status: 409,
      });
    });
  });

  describe("processPaymentWebhook", () => {
    it("ignores duplicate webhook events", async () => {
      paymentsRepository.findWebhookByEventId.mockResolvedValue(
        { id: 1 }
      );

      const result = await ordersService.processPaymentWebhook({
        providerEventId: "evt-1",
        orderId: 1,
        eventType: "payment_succeeded",
        payload: {},
      });

      expect(result.duplicate).toBe(true);
    });

    it("marks order as paid on success webhook", async () => {
      paymentsRepository.findWebhookByEventId.mockResolvedValue(null);
      paymentsRepository.createWebhookEvent.mockResolvedValue({});

      ordersRepository.markOrderAsPaid.mockResolvedValue({});

      const result = await ordersService.processPaymentWebhook({
        providerEventId: "evt-1",
        orderId: 1,
        eventType: "payment_succeeded",
        payload: {},
      });

      expect(ordersRepository.markOrderAsPaid).toHaveBeenCalled();
      expect(result.accepted).toBe(true);
    });

    it("marks order as failed on failed webhook", async () => {
      paymentsRepository.findWebhookByEventId.mockResolvedValue(null);
      paymentsRepository.createWebhookEvent.mockResolvedValue({});

      ordersRepository.markOrderAsFailed.mockResolvedValue({});

      const result = await ordersService.processPaymentWebhook({
        providerEventId: "evt-2",
        orderId: 1,
        eventType: "payment_failed",
        payload: {},
      });

      expect(ordersRepository.markOrderAsFailed).toHaveBeenCalled();
      expect(result.accepted).toBe(true);
    });

    it("throws 400 when providerEventId missing", async () => {
      await expect(
        ordersService.processPaymentWebhook({
          orderId: 1,
          eventType: "payment_succeeded",
          payload: {},
        })
      ).rejects.toMatchObject({
        status: 400,
      });
    });
  });
});