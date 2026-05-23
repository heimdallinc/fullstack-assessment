import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { CartProvider, useCart } from "./CartContext";
import type { Product } from "../types";

const product: Product = {
  id: 1,
  sku: "SKU-001",
  name: "Keyboard",
  description: "Mechanical keyboard",
  price: "89.50",
  stock: 3,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

function CartHarness() {
  const { add, items, remove, total } = useCart();
  const quantity =
    items.find((item) => item.productId === product.id)?.quantity ?? 0;

  return (
    <div>
      <p>Quantity: {quantity}</p>
      <p>Total: ${total.toFixed(2)}</p>
      <button onClick={() => add(product, 2)}>Add two</button>
      <button onClick={() => add(product, 5)}>Add five</button>
      <button onClick={() => remove(product.id)}>Remove</button>
    </div>
  );
}

describe("CartContext", () => {
  it("adds products, caps quantity at available stock, and updates totals", async () => {
    const user = userEvent.setup();

    render(
      <CartProvider>
        <CartHarness />
      </CartProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Add two" }));
    expect(screen.getByText("Quantity: 2")).toBeInTheDocument();
    expect(screen.getByText("Total: $179.00")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Add five" }));
    expect(screen.getByText("Quantity: 3")).toBeInTheDocument();
    expect(screen.getByText("Total: $268.50")).toBeInTheDocument();
  });

  it("removes products from the cart", async () => {
    const user = userEvent.setup();

    render(
      <CartProvider>
        <CartHarness />
      </CartProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Add two" }));
    await user.click(screen.getByRole("button", { name: "Remove" }));

    expect(screen.getByText("Quantity: 0")).toBeInTheDocument();
    expect(screen.getByText("Total: $0.00")).toBeInTheDocument();
  });
});
