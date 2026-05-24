import { useEffect, useState } from "react";
import { listOrdersAdmin, listProducts, updateProductAdmin } from "../api";
import type { Order, Product } from "../types";

export default function AdminPage() {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(
    !!localStorage.getItem("admin_token")
  );
  const [passwordInput, setPasswordInput] = useState("");
  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [editing, setEditing] = useState<Record<number, Partial<Product>>>({});
  const [view, setView] = useState<"products" | "orders">("products");

  const [savingIds, setSavingIds] = useState<Record<number, boolean>>({});
  const [toast, setToast] = useState<{
    message: string;
    type: "success" | "error";
  } | null>(null);

  function showToast(message: string, type: "success" | "error") {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3000);
  }

  useEffect(() => {
    if (isAuthenticated) {
      listOrdersAdmin()
        .then(setOrders)
        .catch(() => handleLogout());
      listProducts()
        .then(setProducts)
        .catch(() => handleLogout());
    }
  }, [isAuthenticated]);

  function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    if (!passwordInput.trim()) return;
    localStorage.setItem("admin_token", passwordInput.trim());
    setIsAuthenticated(true);
    setPasswordInput("");
  }

  function handleLogout() {
    localStorage.removeItem("admin_token");
    setIsAuthenticated(false);
    setOrders([]);
    setProducts([]);
  }

  function onChangeField(id: number, field: keyof Product, value: string) {
    setEditing((prev) => ({
      ...prev,
      [id]: { ...prev[id], [field]: value },
    }));
  }

  async function save(p: Product) {
    const draft = editing[p.id] || {};
    setSavingIds((prev) => ({ ...prev, [p.id]: true }));

    setProducts((current) =>
      current.map((it) =>
        it.id === p.id
          ? { ...it, ...draft, price: String(draft.price ?? it.price) }
          : it
      )
    );

    try {
      await updateProductAdmin(p.id, {
        price: draft.price !== undefined ? Number(draft.price) : undefined,
        stock: draft.stock !== undefined ? Number(draft.stock) : undefined,
        description: draft.description as string | undefined,
        name: draft.name as string | undefined,
      });

      setEditing((prev) => {
        const next = { ...prev };
        delete next[p.id];
        return next;
      });
      showToast("Product updated successfully!", "success");
    } catch (err: any) {
      showToast(err.message || "Failed to save product.", "error");
      if (err.message?.toLowerCase().includes("unauthorized")) handleLogout();
      setProducts((current) => current.map((it) => (it.id === p.id ? p : it)));
    } finally {
      setSavingIds((prev) => ({ ...prev, [p.id]: false }));
    }
  }

  if (!isAuthenticated) {
    return (
      <div
        className="page"
        style={{ maxWidth: "400px", margin: "40px auto", textAlign: "center" }}
      >
        <h1>Admin Access</h1>
        <form
          onSubmit={handleLogin}
          style={{ display: "flex", flexDirection: "column", gap: "16px" }}
        >
          <input
            type="password"
            placeholder="Admin Token"
            value={passwordInput}
            onChange={(e) => setPasswordInput(e.target.value)}
            style={{
              padding: "12px",
              borderRadius: "8px",
              border: "1px solid #d0d0d3",
            }}
          />
          <button type="submit" className="primary">
            Log In
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="page">
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <h1>Admin Dashboard</h1>
        <button
          onClick={handleLogout}
          style={{
            background: "#ef4444",
            color: "white",
            borderColor: "#ef4444",
          }}
        >
          Log Out
        </button>
      </div>

      {toast && <div className={`toast ${toast.type}`}>{toast.message}</div>}
      <div style={{ display: "flex", gap: "8px", marginBottom: "24px" }}>
        <button
          className={view === "products" ? "primary" : ""}
          onClick={() => setView("products")}
        >
          Manage Products
        </button>
        <button
          className={view === "orders" ? "primary" : ""}
          onClick={() => setView("orders")}
        >
          View Orders
        </button>
      </div>
      {view === "products" ? (
        <section>
          <h2>Products</h2>
          <ul className="admin-products">
            {products.map((p, idx) => (
              <li key={idx} className="admin-product">
                <input
                  type="text"
                  defaultValue={p.name}
                  onChange={(e) => onChangeField(p.id, "name", e.target.value)}
                />
                <input
                  type="text"
                  defaultValue={p.price}
                  onChange={(e) => onChangeField(p.id, "price", e.target.value)}
                />
                <input
                  type="text"
                  defaultValue={String(p.stock)}
                  onChange={(e) => onChangeField(p.id, "stock", e.target.value)}
                />
                <textarea
                  defaultValue={p.description}
                  onChange={(e) =>
                    onChangeField(p.id, "description", e.target.value)
                  }
                />
                <button onClick={() => save(p)} disabled={savingIds[p.id]}>
                  {savingIds[p.id] ? "Saving..." : "Save"}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <section>
          <h2>Orders</h2>
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>Customer</th>
                <th>Total</th>
                <th>Status</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o, idx) => (
                <tr key={idx}>
                  <td>{o.id}</td>
                  <td>{o.customerId}</td>
                  <td>${o.totalAmount}</td>
                  <td>{o.status}</td>
                  <td>{new Date(o.createdAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
