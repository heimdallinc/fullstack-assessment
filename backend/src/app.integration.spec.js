process.env.ADMIN_TOKEN = "test-admin-token";
process.env.WEBHOOK_SECRET = "test-webhook-secret";

jest.mock("./repositories/productsRepository", () => ({
  listProducts: jest.fn(),
  getProductById: jest.fn(),
  createProduct: jest.fn(),
  updateProduct: jest.fn(),
}));

jest.mock("./services/ordersService", () => ({
  createOrder: jest.fn(),
  getOrderById: jest.fn(),
  listOrders: jest.fn(),
  chargeOrder: jest.fn(),
  processPaymentWebhook: jest.fn(),
}));

const request = require("supertest");
const productsRepository = require("./repositories/productsRepository");
const ordersService = require("./services/ordersService");
const app = require("./app");

describe("app HTTP integration", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("serves health checks through the Express app", async () => {
    const res = await request(app).get("/health");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });

  it("lists products over HTTP and passes the search query to the repository", async () => {
    productsRepository.listProducts.mockResolvedValue([
      { id: 1, sku: "SKU-001", name: "Keyboard", price: "89.50", stock: 3 },
    ]);

    const res = await request(app).get("/products?q=keyboard");

    expect(res.status).toBe(200);
    expect(res.body).toEqual([
      { id: 1, sku: "SKU-001", name: "Keyboard", price: "89.50", stock: 3 },
    ]);
    expect(productsRepository.listProducts).toHaveBeenCalledWith({
      q: "keyboard",
    });
  });

  it("returns a 404 response when a product does not exist", async () => {
    productsRepository.getProductById.mockResolvedValue(null);

    const res = await request(app).get("/products/999");

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "Product not found" });
  });

  it("creates orders over HTTP and returns the service result", async () => {
    ordersService.createOrder.mockResolvedValue({
      id: 100,
      customerId: "customer_001",
      status: "PENDING",
      totalAmount: "179.00",
    });

    const payload = {
      customerId: "customer_001",
      items: [{ productId: 1, quantity: 2 }],
      totalAmount: 1,
    };

    const res = await request(app).post("/orders").send(payload);

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: 100,
      customerId: "customer_001",
      status: "PENDING",
      totalAmount: "179.00",
    });
    expect(ordersService.createOrder).toHaveBeenCalledWith(payload);
  });

  it("surfaces service validation errors as HTTP errors", async () => {
    const error = new Error("quantity must be a positive integer");
    error.status = 400;
    ordersService.createOrder.mockRejectedValue(error);

    const res = await request(app)
      .post("/orders")
      .send({ customerId: "customer_001", items: [] });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "quantity must be a positive integer" });
  });

  it("charges orders over HTTP with the idempotency key header", async () => {
    ordersService.chargeOrder.mockResolvedValue({
      order: { id: 100, status: "PAID" },
    });

    const res = await request(app)
      .post("/payments/charge")
      .set("Idempotency-Key", "idem-100")
      .send({ orderId: 100 });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ order: { id: 100, status: "PAID" } });
    expect(ordersService.chargeOrder).toHaveBeenCalledWith({
      orderId: 100,
      idempotencyKey: "idem-100",
    });
  });
});
