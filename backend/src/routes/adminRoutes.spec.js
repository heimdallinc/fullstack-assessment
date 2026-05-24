// Set env vars before any module is loaded so requireAdmin picks them up
process.env.ADMIN_TOKEN = "test-secret-token";
process.env.DATABASE_URL = "unused";
process.env.REDIS_URL = "unused";
process.env.FRONTEND_ORIGIN = "http://localhost:5173";
process.env.WEBHOOK_SECRET = "unused";

const request = require("supertest");

// Prevent real DB / Redis connections
jest.mock("../db/postgres", () => ({
  connect: jest.fn(),
  query: jest.fn(),
}));
jest.mock("../db/redis", () => ({
  get: jest.fn(),
  set: jest.fn(),
}));

// Jest mock factory variables must be prefixed with "mock" to bypass scope checks
const mockCreatedProduct = {
  id: 1,
  sku: "SKU-1",
  name: "Widget",
  description: "",
  price: "9.99",
  stock: 10,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};
const mockUpdatedProduct = {
  id: 1,
  sku: "SKU-1",
  name: "Widget Updated",
  description: "",
  price: "9.99",
  stock: 10,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

jest.mock("../repositories/productsRepository", () => ({
  createProduct: jest.fn().mockResolvedValue(mockCreatedProduct),
  updateProduct: jest.fn().mockResolvedValue(mockUpdatedProduct),
}));

const app = require("../app");

describe("Admin routes – authentication", () => {
  beforeEach(() => jest.clearAllMocks());

  describe("POST /admin/products", () => {
    it("returns 401 when Authorization header is absent", async () => {
      const res = await request(app).post("/admin/products").send({});
      expect(res.status).toBe(401);
    });

    it("returns 401 when token is wrong", async () => {
      const res = await request(app)
        .post("/admin/products")
        .set("Authorization", "Bearer wrong-token")
        .send({});
      expect(res.status).toBe(401);
    });

    it("returns 400 (not 401) when token is correct but body is missing required fields", async () => {
      const res = await request(app)
        .post("/admin/products")
        .set("Authorization", "Bearer test-secret-token")
        .send({});
      expect(res.status).toBe(400);
    });

    it("creates a product when token is correct and body is valid", async () => {
      const res = await request(app)
        .post("/admin/products")
        .set("Authorization", "Bearer test-secret-token")
        .send({ sku: "SKU-1", name: "Widget", price: 9.99, stock: 10 });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ sku: "SKU-1", name: "Widget" });
    });
  });

  describe("PATCH /admin/products/:id", () => {
    it("returns 401 without a token", async () => {
      const res = await request(app)
        .patch("/admin/products/1")
        .send({ name: "New name" });
      expect(res.status).toBe(401);
    });

    it("updates the product when the correct token is supplied", async () => {
      const res = await request(app)
        .patch("/admin/products/1")
        .set("Authorization", "Bearer test-secret-token")
        .send({ name: "Widget Updated" });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ name: "Widget Updated" });
    });
  });
});
