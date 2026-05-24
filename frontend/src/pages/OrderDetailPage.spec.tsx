import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { describe, it, expect, vi } from "vitest";
import OrderDetailPage from "./OrderDetailPage";
import * as api from "../api";

vi.mock("../api", () => ({
  getOrder: vi.fn(),
  chargeOrder: vi.fn(),
}));

describe("OrderDetailPage - Concurrency Protection", () => {
  it("should disable the Pay Now button and show loading state when clicked", async () => {
    vi.mocked(api.getOrder).mockResolvedValue({
      id: 1,
      customerId: "customer_001",
      status: "PENDING",
      totalAmount: 100,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      items: [],
      payments: [],
    });

    vi.mocked(api.chargeOrder).mockImplementation(() => {
      return new Promise((resolve) => setTimeout(resolve, 2000));
    });

    render(
      <MemoryRouter initialEntries={["/orders/1"]}>
        <Routes>
          <Route path="/orders/:id" element={<OrderDetailPage />} />
        </Routes>
      </MemoryRouter>
    );

    const payButton = await screen.findByRole("button", { name: /Pay now/i });
    expect(payButton).not.toBeDisabled();

    fireEvent.click(payButton);

    expect(payButton).toBeDisabled();
    expect(payButton.textContent).toMatch(/Charging.../i);

    await waitFor(
      () => {
        expect(
          screen.queryByRole("button", { name: /Charging.../i })
        ).not.toBeInTheDocument();
      },
      { timeout: 3000 }
    );
  });
});
