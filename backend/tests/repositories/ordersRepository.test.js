jest.mock("../../src/db/postgres", () => ({
  query: jest.fn().mockResolvedValue({ rows: [] }),
  connect: jest.fn(),
}));

const ordersRepository = require("../../src/repositories/ordersRepository");

function mockClient(rows = []) {
  return { query: jest.fn().mockResolvedValue({ rows }) };
}

describe("Issue 4: markOrderAsPaid — status guard", () => {
  test("SQL contains AND status = 'PENDING' predicate", async () => {
    const client = mockClient();
    await ordersRepository.markOrderAsPaid(1, client);
    const [sql] = client.query.mock.calls[0];
    expect(sql.replace(/\s+/g, " ").toUpperCase()).toContain(
      "AND STATUS = 'PENDING'"
    );
  });

  test("returns null when order is not PENDING (0 rows affected)", async () => {
    const client = mockClient([]);
    const result = await ordersRepository.markOrderAsPaid(1, client);
    expect(result).toBeNull();
  });

  test("returns updated order when order was PENDING", async () => {
    const paid = { id: 1, status: "PAID", totalAmount: "50.00" };
    const client = mockClient([paid]);
    const result = await ordersRepository.markOrderAsPaid(1, client);
    expect(result).toEqual(paid);
  });

  test("passes orderId as bound parameter", async () => {
    const client = mockClient();
    await ordersRepository.markOrderAsPaid(42, client);
    const [, params] = client.query.mock.calls[0];
    expect(params).toEqual([42]);
  });
});
