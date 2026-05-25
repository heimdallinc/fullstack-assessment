import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import AdminPage from "../pages/AdminPage";
import * as api from "../api";
import { BrowserRouter } from "react-router-dom";

jest.mock("../api");

const mockListOrders = api.listOrdersAdmin as jest.Mock;
const mockListProducts = api.listProducts as jest.Mock;
const mockUpdateProduct = api.updateProductAdmin as jest.Mock;

const renderPage = () =>
  render(
    <BrowserRouter>
      <AdminPage />
    </BrowserRouter>
  );

describe("AdminPage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("loads admin data", async () => {
    mockListOrders.mockResolvedValue([
      { id: 1, customerId: "C1", totalAmount: 100, status: "PENDING", createdAt: new Date().toISOString() },
    ]);

    mockListProducts.mockResolvedValue([
      { id: 1, name: "Test", price: "10", stock: 5, description: "desc" },
    ]);

    renderPage();

    await waitFor(() => {
      expect(mockListOrders).toHaveBeenCalled();
      expect(mockListProducts).toHaveBeenCalled();
    });
  });

  it("allows product edit and save", async () => {
    mockListOrders.mockResolvedValue([]);
    mockListProducts.mockResolvedValue([
      { id: 1, name: "Old", price: "10", stock: 5, description: "desc" },
    ]);

    mockUpdateProduct.mockResolvedValue({});

    renderPage();

    const input = await screen.findByDisplayValue("Old");

    fireEvent.change(input, {
      target: { value: "New Name" },
    });

    const saveButton = screen.getByText(/save/i);
    fireEvent.click(saveButton);

    await waitFor(() => {
      expect(mockUpdateProduct).toHaveBeenCalled();
    });
  });

  it("shows loading state initially", async () => {
    mockListOrders.mockResolvedValue([]);
    mockListProducts.mockResolvedValue([]);

    renderPage();

    expect(screen.getByText(/loading admin data/i)).toBeInTheDocument();
  });
});