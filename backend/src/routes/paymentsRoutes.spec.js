process.env.WEBHOOK_SECRET = "test-webhook-secret";

jest.mock("../services/ordersService", () => ({
  chargeOrder: jest.fn(),
  processPaymentWebhook: jest.fn(),
}));

const request = require("supertest");
const ordersService = require("../services/ordersService");
const app = require("../app");

describe("paymentsRoutes webhook auth", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("rejects webhook requests without the shared secret", async () => {
    const res = await request(app).post("/payments/webhook").send({
      providerEventId: "evt_1",
      orderId: 200,
      eventType: "payment_succeeded",
    });

    expect(res.status).toBe(401);
    expect(ordersService.processPaymentWebhook).not.toHaveBeenCalled();
  });

  it("accepts webhook requests with the configured shared secret", async () => {
    ordersService.processPaymentWebhook.mockResolvedValue({ accepted: true });

    const res = await request(app)
      .post("/payments/webhook")
      // Use a known test secret so local .env values cannot change the expectation.
      .set("X-Webhook-Secret", "test-webhook-secret")
      .send({
        providerEventId: "evt_1",
        orderId: 200,
        eventType: "payment_succeeded",
      });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ accepted: true });
    expect(ordersService.processPaymentWebhook).toHaveBeenCalledWith({
      providerEventId: "evt_1",
      orderId: 200,
      eventType: "payment_succeeded",
      payload: undefined,
    });
  });
});
