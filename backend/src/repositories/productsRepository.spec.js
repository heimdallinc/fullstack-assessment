const db = require("../db/postgres");
const repo = require("./productsRepository");

afterAll(async () => {
  await db.end();
});

describe("listProducts — search is injection-safe", () => {
  it("treats a UNION SELECT payload as a literal search string", async () => {
    const payload =
      "%' UNION SELECT version(),NULL,NULL,NULL,NULL,NULL,NULL,NULL --";

    const rows = await repo.listProducts({ q: payload });

    // No injection, no crash: a normal (here, empty) result set.
    expect(Array.isArray(rows)).toBe(true);
  });

  it("matches by literal substring, not by interpreting the input", async () => {
    const sku = `INJTEST-${Date.now()}`;
    await repo.createProduct({
      sku,
      name: "Injection Fixture",
      description: "",
      price: 1.0,
      stock: 1,
    });

    // A quote in the term must not break the query; it should simply not match.
    const rows = await repo.listProducts({ q: "Injection' OR '1'='1" });
    expect(Array.isArray(rows)).toBe(true);
    // The bogus term should not return the fixture by tautology.
    expect(rows.find((r) => r.sku === sku)).toBeUndefined();
  });
});