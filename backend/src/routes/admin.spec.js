const request = require("supertest");
const app = require("../app");
const db = require("../db/postgres");
const { ADMIN_TOKEN } = require("../config/env");

afterAll(async () => {
  await db.end();
});

describe("admin auth boundary", () => {
  it("rejects PATCH /admin/products with no Authorization header", async () => {
    const res = await request(app)
      .patch("/admin/products/1")
      .send({ price: 9.99 });
    expect(res.status).toBe(401);
  });

  it("rejects an invalid bearer token", async () => {
    const res = await request(app)
      .patch("/admin/products/1")
      .set("Authorization", "Bearer definitely-not-the-token")
      .send({ price: 9.99 });
    expect(res.status).toBe(401);
  });

  it("rejects POST /admin/products with no token", async () => {
    const res = await request(app)
      .post("/admin/products")
      .send({ sku: "X", name: "Y", price: 1, stock: 1 });
    expect(res.status).toBe(401);
  });

  it("passes auth with the configured token", async () => {
    const res = await request(app)
      .patch("/admin/products/999999999")
      .set("Authorization", `Bearer ${ADMIN_TOKEN}`)
      .send({ price: 9.99 });

    // Auth must NOT be the thing that blocks: 404 (no such product) is fine,
    // 200 is fine; 401 would mean the middleware wrongly rejected a valid token.
    expect(res.status).not.toBe(401);
    expect([200, 404]).toContain(res.status);
  });

  it("returns 400 (not 500) when the body is missing", async () => {
    const res = await request(app)
      .patch("/admin/products/1")
      .set("Authorization", `Bearer ${ADMIN_TOKEN}`)
      .set("Content-Type", "application/json");
    // No body sent. The route must not crash on destructuring req.body.
    expect(res.status).not.toBe(500);
  });
});