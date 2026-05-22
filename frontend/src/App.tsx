import { Routes, Route, Link } from "react-router-dom";
import { useEffect, useState } from "react";
import ProductsPage from "./pages/ProductsPage";
import ProductDetailPage from "./pages/ProductDetailPage";
import CartPage from "./pages/CartPage";
import OrderDetailPage from "./pages/OrderDetailPage";
import AdminPage from "./pages/AdminPage";
import OrdersListPage from "./pages/OrdersListPage";
import { useCart } from "./contexts/CartContext";
import type { Order } from "./types";
import { listUserOrders } from "./api";
import { OrderProvider } from "./contexts/OrderContext";
import { AdminProvider } from "./contexts/AdminContext";

// Current user ID (should ideally come from auth context in a real app)
const CURRENT_USER_ID = "customer_001";

export default function App() {
  const { items } = useCart();
  const cartCount = items.reduce((s, i) => s + i.quantity, 0);
  const [userOrders, setUserOrders] = useState<Order[]>([]);

  useEffect(() => {
    // Fetch only the current user's orders
    listUserOrders(CURRENT_USER_ID)
      .then(setUserOrders)
      .catch((err) => {
        console.error("Failed to fetch user orders:", err);
        setUserOrders([]);
      });
  }, []);

  return (
    <div className="app">
      <header className="topbar">
        <Link to="/" className="brand">
          Storefront
        </Link>
        <nav>
          <Link to="/">Products</Link>
          <Link to="/orders">Orders ({userOrders.length})</Link>
          <Link to="/cart">Cart ({cartCount})</Link>
          <Link to="/admin">Admin</Link>
        </nav>
      </header>
      <main className="content">
        <OrderProvider>
          <Routes>
            <Route path="/" element={<ProductsPage />} />
            <Route path="/products/:id" element={<ProductDetailPage />} />
            <Route path="/cart" element={<CartPage />} />
            <Route path="/orders/:id" element={<OrderDetailPage />} />
            <Route
              path="/orders"
              element={<OrdersListPage orders={userOrders} />}
            />
            <Route
              path="/admin"
              element={
                <AdminProvider>
                  <AdminPage />
                </AdminProvider>
              }
            />
          </Routes>
        </OrderProvider>
      </main>
    </div>
  );
}

// Simple inline component for listing user orders
