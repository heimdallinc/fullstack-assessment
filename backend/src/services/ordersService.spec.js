const ordersService = require("./ordersService");
const productsRepository = require("../repositories/productsRepository");
const pool = require("../db/postgres");

describe("ordersService - Concurrency & Data Integrity", () => {
  afterAll(async () => {
    await pool.end();
  });

  it("should prevent overselling when multiple concurrent orders hit the exact same product", async () => {
    const product = await productsRepository.createProduct({
      sku: `RACE-TEST-${Date.now()}`,
      name: "Limited Edition Sneakers",
      price: 150,
      stock: 1,
    });

    const concurrentRequests = 5;
    const requests = [];
    for (let i = 0; i < concurrentRequests; i++) {
      requests.push(
        ordersService.createOrder({
          customerId: `concurrent_user_${i}`,
          items: [{ productId: product.id, quantity: 1 }],
        }).catch((err) => err)
      );
    }

    const results = await Promise.all(requests);
    const successes = results.filter((r) => !(r instanceof Error));
    const failures = results.filter((r) => r instanceof Error);

    expect(successes.length).toBe(1);
    expect(failures.length).toBe(4);

    failures.forEach((fail) => {
      expect(fail.status).toBe(409);
      expect(fail.message).toMatch(/Insufficient stock/);
    });

    const finalProduct = await productsRepository.getProductById(product.id);
    expect(finalProduct.stock).toBe(0);
  });

  it("should prevent double-charging using atomic Redis locks (Idempotency)", async () => {
    const paymentGateway = require("./paymentGateway");
    const product = await productsRepository.createProduct({
      sku: `IDEM-TEST-${Date.now()}`,
      name: "Idempotency Test Product",
      price: 50,
      stock: 10,
    });

    const order = await ordersService.createOrder({
      customerId: "idem_user",
      items: [{ productId: product.id, quantity: 1 }]
    });

    const chargeSpy = jest.spyOn(paymentGateway, "charge");

    const idempotencyKey = `test-key-${Date.now()}`;

    const requests = [
      ordersService.chargeOrder({ orderId: order.id, idempotencyKey }).catch(e => e),
      ordersService.chargeOrder({ orderId: order.id, idempotencyKey }).catch(e => e)
    ];

    const results = await Promise.all(requests);
    const successes = results.filter(r => !(r instanceof Error));
    const failures = results.filter(r => r instanceof Error);

    expect(successes.length).toBe(1);
    expect(failures.length).toBe(1);

    expect(failures[0].status).toBe(409);
    expect(failures[0].message).toMatch(/processing/);
    expect(chargeSpy).toHaveBeenCalledTimes(1);

    chargeSpy.mockRestore();
  });
});