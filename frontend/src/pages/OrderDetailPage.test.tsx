import { render, act, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import OrderDetailPage from "./OrderDetailPage";
import * as api from "../api";

vi.mock("../api", () => ({
  getOrder: vi.fn(),
  chargeOrder: vi.fn(),
}));

const pendingOrder = {
  id: 1,
  status: "PENDING",
  totalAmount: "10.00",
  customerId: "c1",
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  items: [],
  payments: [],
};

const paidOrder = { ...pendingOrder, status: "PAID" };

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/orders/1"]}>
      <Routes>
        <Route path="/orders/:id" element={<OrderDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("OrderDetailPage – polling interval", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(api.getOrder).mockResolvedValue(pendingOrder);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("stops polling after the component is unmounted (no memory leak)", async () => {
    const { unmount } = renderPage();

    await act(async () => {
      await Promise.resolve(); // flush initial getOrder promise
    });

    const callsBefore = vi.mocked(api.getOrder).mock.calls.length;

    unmount();

    await act(async () => {
      vi.advanceTimersByTime(8000); // well past the 2-second interval
      await Promise.resolve();
    });

    expect(vi.mocked(api.getOrder).mock.calls.length).toBe(callsBefore);
  });

  it("stops polling automatically once the order reaches a terminal status", async () => {
    vi.mocked(api.getOrder)
      .mockResolvedValueOnce(pendingOrder) // initial load
      .mockResolvedValue(paidOrder); // first poll returns PAID

    renderPage();

    await act(async () => {
      await Promise.resolve();
    });

    // Trigger first interval tick – order becomes PAID
    await act(async () => {
      vi.advanceTimersByTime(2000);
      await Promise.resolve();
    });

    const callsAfterPaid = vi.mocked(api.getOrder).mock.calls.length;

    // Advance well beyond another interval – interval should be cleared
    await act(async () => {
      vi.advanceTimersByTime(10000);
      await Promise.resolve();
    });

    expect(vi.mocked(api.getOrder).mock.calls.length).toBe(callsAfterPaid);
  });

  it("shows an error message when payment fails", async () => {
    vi.mocked(api.chargeOrder).mockRejectedValue(new Error("Card declined"));

    renderPage();

    await act(async () => {
      await Promise.resolve();
    });

    const payButton = screen.getByRole("button", { name: /pay now/i });
    await act(async () => {
      payButton.click();
      await Promise.resolve();
    });

    expect(screen.getByText("Card declined")).toBeInTheDocument();
  });
});
