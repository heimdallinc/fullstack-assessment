jest.mock("../../src/db/postgres", () => ({
  query: jest.fn().mockResolvedValue({ rows: [] }),
  connect: jest.fn(),
}));

const productsRepository = require("../../src/repositories/productsRepository");

function mockClient(rows = []) {
  return { query: jest.fn().mockResolvedValue({ rows }) };
}

describe("Issue 1: listProducts — parameterized query", () => {
  test("does not interpolate q into SQL string", async () => {
    const client = mockClient();
    const injection = "' OR '1'='1";
    await productsRepository.listProducts({ q: injection }, client);
    const [sql] = client.query.mock.calls[0];
    expect(sql).not.toContain(injection);
  });

  test("passes q as bound parameter with ILIKE wildcards", async () => {
    const client = mockClient();
    await productsRepository.listProducts({ q: "widget" }, client);
    const [sql, params] = client.query.mock.calls[0];
    expect(sql).toContain("$1");
    expect(params).toEqual(["%widget%"]);
  });

  test("returns all products when no q provided", async () => {
    const rows = [{ id: 1, name: "Widget" }];
    const client = mockClient(rows);
    const result = await productsRepository.listProducts({}, client);
    expect(result).toEqual(rows);
  });
});

describe("Issue 2: getProductByIdForUpdate — FOR UPDATE clause", () => {
  test("SQL contains FOR UPDATE", async () => {
    const client = mockClient([{ id: 1, stock: 5 }]);
    await productsRepository.getProductByIdForUpdate(1, client);
    const [sql] = client.query.mock.calls[0];
    expect(sql.replace(/\s+/g, " ").toUpperCase()).toContain("FOR UPDATE");
  });

  test("passes productId as bound parameter", async () => {
    const client = mockClient([{ id: 1, stock: 5 }]);
    await productsRepository.getProductByIdForUpdate(1, client);
    const [, params] = client.query.mock.calls[0];
    expect(params).toEqual([1]);
  });

  test("returns the matching product row", async () => {
    const product = { id: 1, name: "Widget", price: "10.00", stock: 5 };
    const client = mockClient([product]);
    const result = await productsRepository.getProductByIdForUpdate(1, client);
    expect(result).toEqual(product);
  });

  test("returns null when product not found", async () => {
    const client = mockClient([]);
    const result = await productsRepository.getProductByIdForUpdate(999, client);
    expect(result).toBeNull();
  });
});
