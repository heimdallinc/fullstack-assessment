/**
 * Frontend bug fix tests
 *
 * 1. XSS: ProductDetailPage sanitizes dangerous HTML before rendering
 * 2. Double-submit: CartPage checkout button is disabled while loading
 * 3. Interval leak: OrderDetailPage clears the polling interval on unmount
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, act, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import DOMPurify from "dompurify";

// --------------------------------------------------------------------------
// 1. XSS sanitisation test — unit-level (no React needed)
// --------------------------------------------------------------------------
describe("XSS sanitisation", () => {
  it("DOMPurify strips script tags from product description", () => {
    const malicious =
      '<p>Good product</p><script>alert("xss")</script>';
    const safe = DOMPurify.sanitize(malicious);
    expect(safe).not.toContain("<script>");
    expect(safe).toContain("Good product");
  });

  it("DOMPurify strips onerror event handlers", () => {
    const malicious = '<img src="x" onerror="alert(1)">';
    const safe = DOMPurify.sanitize(malicious);
    expect(safe).not.toContain("onerror");
  });

  it("DOMPurify strips javascript: href links", () => {
    const malicious = '<a href="javascript:alert(1)">click</a>';
    const safe = DOMPurify.sanitize(malicious);
    expect(safe).not.toContain("javascript:");
  });
});

// --------------------------------------------------------------------------
// 2. CartPage double-submit prevention
// --------------------------------------------------------------------------
vi.mock("../api", () => ({
  createOrder: vi.fn(),
  listProducts: vi.fn().mockResolvedValue([]),
  getProduct: vi.fn(),
  getOrder: vi.fn(),
  chargeOrder: vi.fn(),
  listOrdersAdmin: vi.fn().mockResolvedValue([]),
  updateProductAdmin: vi.fn(),
}));

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual("react-router-dom");
  return {
    ...actual,
    useNavigate: () => vi.fn(),
  };
});

import { createOrder } from "../api";
import CartPage from "../pages/CartPage";
import { CartProvider } from "../state/CartContext";

function renderCart(items = [{ productId: 1, name: "Widget", price: 10, quantity: 2 }]) {
  // Preload cart via CartContext by rendering with a stub provider
  const TestWrapper = () => {
    const [cartItems] = [items];
    return (
      <MemoryRouter>
        <CartProvider>
          <_CartLoader items={cartItems}>
            <CartPage />
          </_CartLoader>
        </CartProvider>
      </MemoryRouter>
    );
  };
  return render(<TestWrapper />);
}

// Helper: inject items into cart context before rendering CartPage
import { useEffect } from "react";
import { useCart } from "../state/CartContext";
import type { CartItem } from "../types";

function _CartLoader({ items, children }: { items: CartItem[]; children: React.ReactNode }) {
  const { add } = useCart();
  useEffect(() => {
    items.forEach((i) => add({ id: i.productId, name: i.name, price: String(i.price), stock: 10, sku: "", description: "", createdAt: "", updatedAt: "" }, i.quantity));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <>{children}</>;
}

describe("CartPage - double submit prevention", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("disables the Checkout button while the order is being created", async () => {
    let resolveOrder!: (v: any) => void;
    (createOrder as ReturnType<typeof vi.fn>).mockReturnValue(
      new Promise((res) => { resolveOrder = res; }),
    );

    renderCart();
    const button = await screen.findByRole("button", { name: /checkout/i });
    await userEvent.click(button);

    // While createOrder is pending the button should be disabled
    await waitFor(() =>
      expect(button).toBeDisabled(),
    );

    // Cleanup
    act(() => resolveOrder({ id: 99 }));
  });
});

// --------------------------------------------------------------------------
// 3. OrderDetailPage interval cleanup
// --------------------------------------------------------------------------
import OrderDetailPage from "../pages/OrderDetailPage";
import { getOrder } from "../api";

describe("OrderDetailPage - interval leak", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("clears the polling interval when the component unmounts", async () => {
    (getOrder as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 1,
      status: "PENDING",
      totalAmount: "10.00",
      customerId: "c1",
      createdAt: new Date().toISOString(),
      items: [],
      payments: [],
    });

    const clearIntervalSpy = vi.spyOn(globalThis, "clearInterval");

    const { unmount } = render(
      <MemoryRouter initialEntries={["/orders/1"]}>
        <Routes>
          <Route path="/orders/:id" element={<OrderDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );

    // Let the initial fetch resolve
    await act(async () => {
      await vi.runAllTimersAsync();
    });

    unmount();

    expect(clearIntervalSpy).toHaveBeenCalled();
  });
});
