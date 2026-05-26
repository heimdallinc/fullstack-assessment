import { render, screen, act } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import OrderDetailPage from "../pages/OrderDetailPage";
import * as api from "../api";
import type { Order } from "../types";

const mockOrder: Order = {
  id: 1,
  customerId: "customer_001",
  totalAmount: "99.99",
  status: "PENDING",
  createdAt: "2024-01-01T00:00:00Z",
  updatedAt: "2024-01-01T00:00:00Z",
  items: [],
  payments: [],
};

function renderPage(orderId = "1") {
  return render(
    <MemoryRouter initialEntries={[`/orders/${orderId}`]}>
      <Routes>
        <Route path="/orders/:id" element={<OrderDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("OrderDetailPage", () => {
  let getOrderSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    getOrderSpy = vi
      .spyOn(api, "getOrder")
      .mockResolvedValue(mockOrder);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("clears the polling interval when unmounted (no memory leak)", async () => {
    const { unmount } = renderPage();

    // Let the initial getOrder call resolve
    await act(async () => {
      await Promise.resolve();
    });

    await screen.findByText("Order #1");

    const callsAfterMount = getOrderSpy.mock.calls.length;
    expect(callsAfterMount).toBeGreaterThanOrEqual(1);

    // Advance time to trigger one polling cycle
    await act(async () => {
      vi.advanceTimersByTime(2100);
      await Promise.resolve();
    });

    const callsAfterTick = getOrderSpy.mock.calls.length;
    expect(callsAfterTick).toBeGreaterThan(callsAfterMount);

    // Unmount - this should call clearInterval
    unmount();

    const callsAfterUnmount = getOrderSpy.mock.calls.length;

    // Advance time well past another interval cycle
    await act(async () => {
      vi.advanceTimersByTime(6000);
      await Promise.resolve();
    });

    // No additional calls should have been made after unmount
    expect(getOrderSpy.mock.calls.length).toBe(callsAfterUnmount);
  });
});

