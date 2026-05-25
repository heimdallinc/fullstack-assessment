jest.mock("../../src/db/postgres", () => ({
  query: jest.fn().mockResolvedValue({ rows: [] }),
  connect: jest.fn(),
}));
jest.mock("../../src/db/redis", () => ({
  get: jest.fn().mockResolvedValue(null),
  set: jest.fn().mockResolvedValue("OK"),
}));
jest.mock("../../src/repositories/productsRepository", () => ({
  listProducts: jest.fn().mockResolvedValue([]),
  getProductById: jest.fn(),
  getProductByIdForUpdate: jest.fn(),
  createProduct: jest.fn(),
  updateProduct: jest.fn(),
  decrementStock: jest.fn(),
}));
jest.mock("../../src/repositories/ordersRepository", () => ({
  getOrderById: jest.fn(),
  getOrderByIdForUpdate: jest.fn(),
  getOrderWithDetails: jest.fn(),
  markOrderAsPaid: jest.fn(),
  createOrder: jest.fn(),
  listOrders: jest.fn(),
}));
jest.mock("../../src/repositories/paymentsRepository", () => ({
  createPayment: jest.fn(),
  findPaymentByIdempotencyKey: jest.fn(),
  createWebhookEvent: jest.fn(),
}));

const request = require("supertest");
const app = require("../../src/app");
const { ADMIN_TOKEN } = require("../../src/config/env");
const productsRepository = require("../../src/repositories/productsRepository");

describe("Issue 9: Admin routes require authentication", () => {
  beforeEach(() => jest.clearAllMocks());

  test("POST /admin/products returns 401 with no Authorization header", async () => {
    const res = await request(app)
      .post("/admin/products")
      .send({ name: "Evil Product", sku: "EVIL", price: 0, stock: 0 });

    expect(res.status).toBe(401);
  });

  test("PATCH /admin/products/:id returns 401 with no Authorization header", async () => {
    const res = await request(app)
      .patch("/admin/products/1")
      .send({ price: 0.01 });

    expect(res.status).toBe(401);
  });

  test("POST /admin/products returns 401 with wrong token", async () => {
    const res = await request(app)
      .post("/admin/products")
      .set("Authorization", "Bearer wrong-token")
      .send({ name: "Evil Product" });

    expect(res.status).toBe(401);
  });

  test("PATCH /admin/products/:id returns 401 with wrong token", async () => {
    const res = await request(app)
      .patch("/admin/products/1")
      .set("Authorization", "Bearer wrong-token")
      .send({ price: 99 });

    expect(res.status).toBe(401);
  });

  test("PATCH /admin/products/:id passes auth check with correct token", async () => {
    productsRepository.updateProduct.mockResolvedValue({
      id: 1,
      name: "Widget",
      sku: "W1",
      price: "99.00",
      stock: 10,
      description: "",
    });

    const res = await request(app)
      .patch("/admin/products/1")
      .set("Authorization", `Bearer ${ADMIN_TOKEN}`)
      .send({ price: 99 });

    expect(res.status).not.toBe(401);
  });

  test("POST /admin/products passes auth check with correct token", async () => {
    productsRepository.createProduct.mockResolvedValue({
      id: 2,
      name: "New Product",
      sku: "NP1",
      price: "10.00",
      stock: 5,
      description: "",
    });

    const res = await request(app)
      .post("/admin/products")
      .set("Authorization", `Bearer ${ADMIN_TOKEN}`)
      .send({ name: "New Product", sku: "NP1", price: 10, stock: 5 });

    expect(res.status).not.toBe(401);
  });
});
