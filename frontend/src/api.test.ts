import { afterEach, describe, expect, it, vi } from "vitest";
import { chargeOrder, listProducts } from "./api";

describe("api client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("encodes product search terms before sending them to the API", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [],
    });
    vi.stubGlobal("fetch", fetchMock);

    await listProducts("keyboard & mouse");

    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:3000/products?q=keyboard%20%26%20mouse",
      expect.objectContaining({
        headers: expect.objectContaining({
          "Content-Type": "application/json",
        }),
      }),
    );
  });

  it("sends the idempotency key when charging an order", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ order: { id: 42, status: "PAID" } }),
    });
    vi.stubGlobal("fetch", fetchMock);

    await chargeOrder(42, "idem-123");

    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:3000/payments/charge",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          "Content-Type": "application/json",
          "Idempotency-Key": "idem-123",
        }),
        body: JSON.stringify({ orderId: 42 }),
      }),
    );
  });

  it("throws API error messages returned by the backend", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        statusText: "Conflict",
        json: async () => ({ error: "Insufficient stock" }),
      }),
    );

    await expect(listProducts()).rejects.toThrow("Insufficient stock");
  });
});
