import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, act, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import OrderDetailPage from "./OrderDetailPage";
import * as api from "../api";

const pendingOrder = {
  id: 1,
  customerId: "customer_001",
  totalAmount: "10.00",
  status: "PENDING",
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  items: [],
  payments: [],
};

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/orders/1"]}>
      <Routes>
        <Route path="/orders/:id" element={<OrderDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("OrderDetailPage polling cleanup", () => {
  it("stops calling getOrder after unmount", async () => {
    const getOrder = vi
      .spyOn(api, "getOrder")
      .mockResolvedValue(pendingOrder as any);

    const { unmount } = renderPage();

    // 1. Trigger the initial mount and first API call
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    const callsBeforeUnmount = getOrder.mock.calls.length;
    expect(callsBeforeUnmount).toBeGreaterThanOrEqual(1);

    // 2. Unmount and try to trigger another poll
    unmount();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10000);
    });

    // Should not have increased
    expect(getOrder.mock.calls.length).toBe(callsBeforeUnmount);
  });

  it("renders the charge control for a pending order", async () => {
    vi.spyOn(api, "getOrder").mockResolvedValue(pendingOrder as any);

    renderPage();

    // Move forward in time to resolve the promise and effect
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    // Check the DOM synchronously after the timers advanced
    expect(
      screen.getByRole("button", { name: /pay now/i }),
    ).toBeInTheDocument();
  });
});
