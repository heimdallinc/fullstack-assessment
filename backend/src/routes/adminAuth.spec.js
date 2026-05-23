process.env.ADMIN_TOKEN = "test-admin-token";

jest.mock("../services/ordersService", () => ({
  createOrder: jest.fn(),
  getOrderById: jest.fn(),
  listOrders: jest.fn(),
}));

jest.mock("../repositories/productsRepository", () => ({
  createProduct: jest.fn(),
  updateProduct: jest.fn(),
}));

const request = require("supertest");
const ordersService = require("../services/ordersService");
const productsRepository = require("../repositories/productsRepository");
const app = require("../app");

describe("admin authorization", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("rejects admin product updates without a bearer token", async () => {
    const res = await request(app)
      .patch("/admin/products/1")
      .send({ stock: 10 });

    expect(res.status).toBe(401);
    expect(productsRepository.updateProduct).not.toHaveBeenCalled();
  });

  it("allows admin product updates with the configured bearer token", async () => {
    productsRepository.updateProduct.mockResolvedValue({
      id: 1,
      sku: "SKU-001",
      name: "Keyboard",
      price: "89.50",
      stock: 10,
      description: "Updated",
    });

    const res = await request(app)
      .patch("/admin/products/1")
      // Use a test-only token so local .env values cannot change the assertion.
      .set("Authorization", "Bearer test-admin-token")
      .send({ stock: 10 });

    expect(res.status).toBe(200);
    expect(productsRepository.updateProduct).toHaveBeenCalledWith("1", {
      price: undefined,
      stock: 10,
      description: undefined,
      name: undefined,
    });
  });

  it("rejects invalid admin product update values", async () => {
    const res = await request(app)
      .patch("/admin/products/1")
      .set("Authorization", "Bearer test-admin-token")
      .send({ price: -1, stock: 1.5 });

    expect(res.status).toBe(400);
    expect(productsRepository.updateProduct).not.toHaveBeenCalled();
  });

  it("protects admin order listing", async () => {
    const res = await request(app).get("/orders");

    expect(res.status).toBe(401);
    expect(ordersService.listOrders).not.toHaveBeenCalled();
  });

  it("allows admin order listing with the configured bearer token", async () => {
    ordersService.listOrders.mockResolvedValue([{ id: 1, status: "PENDING" }]);

    const res = await request(app)
      .get("/orders")
      .set("Authorization", "Bearer test-admin-token");

    expect(res.status).toBe(200);
    expect(res.body).toEqual([{ id: 1, status: "PENDING" }]);
    expect(ordersService.listOrders).toHaveBeenCalledWith({
      limit: 50,
      offset: 0,
    });
  });
});
