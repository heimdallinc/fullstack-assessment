const request = require("supertest");
const server = require("../src/server.js");

describe("Orders & Payments", () => {
  let orderId;

  beforeAll(async () => {
    const res = await request(app)
      .post("/orders")
      .send({
        customerId: "test-customer",
        items: [{ productId: 1, quantity: 1 }],
      });
    expect(res.statusCode).toBe(201);
    orderId = res.body.id;
  });

  afterAll(async () => {
    // Close connections to avoid Jest open handle warnings
    await server.close();
  });

  it("should not double charge same idempotency key", async () => {
    const key = `test-key-${Date.now()}`;

    const res1 = await request(app)
      .post("/payments/charge")
      .set("Idempotency-Key", key)
      .send({ orderId });

    const res2 = await request(app)
      .post("/payments/charge")
      .set("Idempotency-Key", key)
      .send({ orderId });

    expect(res1.statusCode).toBe(200);
    expect(res2.statusCode).toBe(200);
    expect(res1.body.payment.id).toBe(res2.body.payment.id);
  });

  it("should reject zero quantity items", async () => {
    const res = await request(app)
      .post("/orders")
      .send({
        customerId: "test-customer",
        items: [{ productId: 1, quantity: 0 }],
      });
    expect(res.statusCode).toBe(400);
  });

  it("should reject oversell attempts", async () => {
    const res = await request(app)
      .post("/orders")
      .send({
        customerId: "test-customer",
        items: [{ productId: 1, quantity: 999999 }],
      });
    expect(res.statusCode).toBe(409);
  });
});