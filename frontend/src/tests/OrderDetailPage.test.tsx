import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import OrderDetailPage from "../pages/OrderDetailPage";
import * as api from "../api";
import { BrowserRouter } from "react-router-dom";

jest.mock("../api");

const mockGetOrder = api.getOrder as jest.Mock;
const mockChargeOrder = api.chargeOrder as jest.Mock;

const renderPage = () =>
  render(
    <BrowserRouter>
      <OrderDetailPage />
    </BrowserRouter>
  );

describe("OrderDetailPage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("loads order on mount", async () => {
    mockGetOrder.mockResolvedValue({
      id: 1,
      status: "PENDING",
      totalAmount: 100,
      items: [],
      payments: [],
    });

    renderPage();

    await waitFor(() => {
      expect(mockGetOrder).toHaveBeenCalled();
    });
  });

  it("calls chargeOrder when pay is clicked", async () => {
    mockGetOrder.mockResolvedValue({
      id: 1,
      status: "PENDING",
      totalAmount: 100,
      items: [],
      payments: [],
    });

    mockChargeOrder.mockResolvedValue({
      order: {
        id: 1,
        status: "PAID",
        totalAmount: 100,
        items: [],
        payments: [],
      },
    });

    renderPage();

    const button = await screen.findByText(/pay now/i);
    fireEvent.click(button);

    await waitFor(() => {
      expect(mockChargeOrder).toHaveBeenCalled();
    });
  });

  it("prevents double payment", async () => {
    mockGetOrder.mockResolvedValue({
      id: 1,
      status: "PENDING",
      totalAmount: 100,
      items: [],
      payments: [],
    });

    renderPage();

    const button = await screen.findByText(/pay now/i);

    fireEvent.click(button);
    fireEvent.click(button);

    await waitFor(() => {
      // should only allow one payment request
      expect(mockChargeOrder).toHaveBeenCalledTimes(1);
    });
  });
});