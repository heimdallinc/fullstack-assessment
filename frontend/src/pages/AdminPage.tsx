import { useEffect, useState } from "react";
import { listOrdersAdmin, listProducts, updateProductAdmin } from "../api";
import type { Order, Product } from "../types";

export default function AdminPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [editing, setEditing] = useState<Record<number, Partial<Product>>>({});
  const [savingProductId, setSavingProductId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function loadAdminData() {
      try {
        const [ordersData, productsData] = await Promise.all([
          listOrdersAdmin(),
          listProducts(),
        ]);
        setOrders(ordersData);
        setProducts(productsData);
        setError(null);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Unable to load admin data",
        );
      }
    }

    loadAdminData();
  }, []);

  function onChangeField(id: number, field: keyof Product, value: string) {
    setEditing((prev) => ({
      ...prev,
      [id]: { ...prev[id], [field]: value },
    }));
  }

  async function save(p: Product) {
    const draft = editing[p.id] || {};
    const price = draft.price !== undefined ? Number(draft.price) : undefined;
    const stock = draft.stock !== undefined ? Number(draft.stock) : undefined;

    if (price !== undefined && (!Number.isFinite(price) || price <= 0)) {
      setError("Price must be a positive number");
      return;
    }
    if (stock !== undefined && (!Number.isInteger(stock) || stock < 0)) {
      setError("Stock must be a non-negative integer");
      return;
    }

    setSavingProductId(p.id);
    setError(null);

    try {
      const updated = await updateProductAdmin(p.id, {
        price,
        stock,
        description: draft.description as string | undefined,
        name: draft.name as string | undefined,
      });

      // Only update local state after the server accepts the change.
      setProducts((current) =>
        current.map((it) => (it.id === p.id ? updated : it)),
      );
      setEditing((prev) => {
        const next = { ...prev };
        delete next[p.id];
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save product");
    } finally {
      setSavingProductId(null);
    }
  }

  return (
    <div className="page">
      <h1>Admin</h1>

      {error && <p role="alert">{error}</p>}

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
            {orders.map((o) => (
              <tr key={o.id}>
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

      <section>
        <h2>Products</h2>
        <ul className="admin-products">
          {products.map((p) => (
            <li key={p.id} className="admin-product">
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
              <button
                disabled={savingProductId === p.id}
                onClick={() => save(p)}
              >
                {savingProductId === p.id ? "Saving..." : "Save"}
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
