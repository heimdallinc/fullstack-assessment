jest.mock("../repositories/ordersRepository", () => ({
  createOrder: jest.fn(),
  getOrderById: jest.fn(),
  markOrderAsPaid: jest.fn(),
  getOrderWithDetails: jest.fn(),
  listOrders: jest.fn(),
}));

jest.mock("../repositories/productsRepository", () => ({
  getProductById: jest.fn(),
  getProductByIdForUpdate: jest.fn(),
  decrementStock: jest.fn(),
}));

jest.mock("../repositories/paymentsRepository", () => ({
  createPayment: jest.fn(),
  findPaymentByIdempotencyKey: jest.fn(),
  createWebhookEvent: jest.fn(),
}));

jest.mock("../services/paymentGateway", () => ({
  charge: jest.fn(),
}));

jest.mock("../db/redis", () => ({
  get: jest.fn(),
  set: jest.fn(),
}));

const mockClient = {
  query: jest.fn(),
  release: jest.fn(),
};

jest.mock("../db/postgres", () => ({
  connect: jest.fn(() => Promise.resolve(mockClient)),
}));

const ordersRepository = require("../repositories/ordersRepository");
const productsRepository = require("../repositories/productsRepository");
const ordersService = require("./ordersService");

describe("ordersService.createOrder", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("locks products, computes the total server-side, and creates the order in one transaction", async () => {
    productsRepository.getProductByIdForUpdate.mockImplementation((id) => {
      const products = {
        1: { id: 1, name: "Keyboard", price: "89.50", stock: 5 },
        2: { id: 2, name: "Mouse", price: "20.00", stock: 10 },
      };
      return Promise.resolve(products[id]);
    });
    productsRepository.decrementStock.mockResolvedValue({});
    ordersRepository.createOrder.mockResolvedValue({
      id: 123,
      customerId: "customer_001",
      totalAmount: "199.00",
      status: "PENDING",
    });

    const order = await ordersService.createOrder({
      customerId: "customer_001",
      items: [
        { productId: 2, quantity: 1 },
        { productId: 1, quantity: 2 },
      ],
      totalAmount: 0.01,
    });

    expect(order.id).toBe(123);
    expect(mockClient.query).toHaveBeenNthCalledWith(1, "BEGIN");
    expect(mockClient.query).toHaveBeenLastCalledWith("COMMIT");
    expect(productsRepository.getProductByIdForUpdate).toHaveBeenNthCalledWith(
      1,
      1,
      mockClient,
    );
    expect(productsRepository.getProductByIdForUpdate).toHaveBeenNthCalledWith(
      2,
      2,
      mockClient,
    );
    expect(productsRepository.decrementStock).toHaveBeenCalledWith(
      1,
      2,
      mockClient,
    );
    expect(productsRepository.decrementStock).toHaveBeenCalledWith(
      2,
      1,
      mockClient,
    );
    expect(ordersRepository.createOrder).toHaveBeenCalledWith(
      {
        customerId: "customer_001",
        totalAmount: 199,
        items: [
          { productId: 1, quantity: 2, unitPrice: 89.5 },
          { productId: 2, quantity: 1, unitPrice: 20 },
        ],
      },
      mockClient,
    );
  });

  it("aggregates duplicate product ids before validating and decrementing stock", async () => {
    productsRepository.getProductByIdForUpdate.mockResolvedValue({
      id: 1,
      name: "Keyboard",
      price: "89.50",
      stock: 5,
    });
    productsRepository.decrementStock.mockResolvedValue({});
    ordersRepository.createOrder.mockResolvedValue({ id: 124 });

    await ordersService.createOrder({
      customerId: "customer_001",
      items: [
        { productId: 1, quantity: 2 },
        { productId: 1, quantity: 3 },
      ],
    });

    expect(productsRepository.getProductByIdForUpdate).toHaveBeenCalledTimes(1);
    expect(productsRepository.decrementStock).toHaveBeenCalledWith(
      1,
      5,
      mockClient,
    );
    expect(ordersRepository.createOrder).toHaveBeenCalledWith(
      expect.objectContaining({ totalAmount: 447.5 }),
      mockClient,
    );
  });

  it("rolls back when stock is insufficient", async () => {
    productsRepository.getProductByIdForUpdate.mockResolvedValue({
      id: 1,
      name: "Keyboard",
      price: "89.50",
      stock: 1,
    });

    await expect(
      ordersService.createOrder({
        customerId: "customer_001",
        items: [{ productId: 1, quantity: 2 }],
      }),
    ).rejects.toMatchObject({ status: 409 });

    expect(mockClient.query).toHaveBeenNthCalledWith(1, "BEGIN");
    expect(mockClient.query).toHaveBeenLastCalledWith("ROLLBACK");
    expect(productsRepository.decrementStock).not.toHaveBeenCalled();
    expect(ordersRepository.createOrder).not.toHaveBeenCalled();
  });

  it("rejects invalid quantities before opening a transaction", async () => {
    await expect(
      ordersService.createOrder({
        customerId: "customer_001",
        items: [{ productId: 1, quantity: 0 }],
      }),
    ).rejects.toMatchObject({ status: 400 });

    expect(mockClient.query).not.toHaveBeenCalled();
    expect(productsRepository.getProductByIdForUpdate).not.toHaveBeenCalled();
  });
});
