import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, it, expect, vi, beforeEach } from "vitest";
import ProductDetailPage from "../pages/ProductDetailPage";
import * as api from "../api";
import { CartProvider } from "../state/CartContext";
import type { Product } from "../types";

const mockProduct: Product = {
  id: 1,
  sku: "SKU-001",
  name: "Test Product",
  description: '<script>alert("xss")</script><b>Bold</b>',
  price: "99.99",
  stock: 10,
  createdAt: "2024-01-01T00:00:00Z",
  updatedAt: "2024-01-01T00:00:00Z",
};

function renderPage(productId = "1") {
  return render(
    <CartProvider>
      <MemoryRouter initialEntries={[`/products/${productId}`]}>
        <Routes>
          <Route path="/products/:id" element={<ProductDetailPage />} />
        </Routes>
      </MemoryRouter>
    </CartProvider>,
  );
}

describe("ProductDetailPage", () => {
  beforeEach(() => {
    vi.spyOn(api, "getProduct").mockResolvedValue(mockProduct);
  });

  it("renders description as plain text, not HTML", async () => {
    renderPage();
    const desc = await screen.findByText(
      '<script>alert("xss")</script><b>Bold</b>',
    );
    // The content must appear as literal text, not be parsed as markup
    expect(desc.tagName).toBe("P");
    // There must be no <script> or <b> elements injected into the DOM
    expect(document.querySelector("script[data-xss]")).toBeNull();
    expect(
      document.querySelector(".description b, .description script"),
    ).toBeNull();
  });

  it("does not execute injected script tags from description", async () => {
    const alertSpy = vi.spyOn(window, "alert").mockImplementation(() => {});
    renderPage();
    await screen.findByText('<script>alert("xss")</script><b>Bold</b>');
    expect(alertSpy).not.toHaveBeenCalled();
  });
});
