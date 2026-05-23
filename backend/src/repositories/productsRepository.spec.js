const productsRepository = require("./productsRepository");

describe("productsRepository.listProducts", () => {
  it("parameterizes search input instead of interpolating SQL", async () => {
    const client = {
      query: jest.fn().mockResolvedValue({ rows: [] }),
    };
    const maliciousSearch = "keyboard%' OR 1=1 --";

    await productsRepository.listProducts({ q: maliciousSearch }, client);

    expect(client.query).toHaveBeenCalledTimes(1);
    const [query, params] = client.query.mock.calls[0];

    expect(query).toContain("WHERE name ILIKE $1 OR sku ILIKE $1");
    expect(query).not.toContain(maliciousSearch);
    expect(params).toEqual([`%${maliciousSearch}%`]);
  });
});
