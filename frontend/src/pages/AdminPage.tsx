import { useEffect, useState } from "react";
import { listOrdersAdmin, listProducts, updateProductAdmin } from "../api";
import type { Order, Product } from "../types";

export default function AdminPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [editing, setEditing] = useState<Record<number, Partial<Product>>>({});
  const [saving, setSaving] = useState<Record<number, boolean>>({});
  const [errors, setErrors] = useState<Record<number, string>>({});

  useEffect(() => {
    listOrdersAdmin().then(setOrders);
    listProducts().then(setProducts);
  }, []);

  function onChangeField(id: number, field: keyof Product, value: string) {
    setEditing((prev) => ({
      ...prev,
      [id]: { ...prev[id], [field]: value },
    }));
  }

  async function save(p: Product) {
    const draft = editing[p.id] || {};
    setSaving((s) => ({ ...s, [p.id]: true }));
    setErrors((e) => ({ ...e, [p.id]: "" }));

    try {
      // FIX: Previously the UI was updated BEFORE the API call succeeded.
      // If the API call failed, the UI showed stale/wrong data with no error.
      // Now: await the API call first, then update state with server response.
      const updated = await updateProductAdmin(p.id, {
        price: draft.price !== undefined ? Number(draft.price) : undefined,
        stock: draft.stock !== undefined ? Number(draft.stock) : undefined,
        description: draft.description as string | undefined,
        name: draft.name as string | undefined,
      });

      // Update UI from the server's confirmed response
      setProducts((current) =>
        current.map((it) => (it.id === p.id ? updated : it)),
      );
      // Clear the draft for this product after successful save
      setEditing((prev) => {
        const next = { ...prev };
        delete next[p.id];
        return next;
      });
    } catch (err: any) {
      setErrors((e) => ({ ...e, [p.id]: err.message || "Save failed" }));
    } finally {
      setSaving((s) => ({ ...s, [p.id]: false }));
    }
  }

  return (
    <div className="page">
      <h1>Admin</h1>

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
            // FIX: Use product id as key instead of array index
            <li key={p.id} className="admin-product">
              <input
                type="text"
                defaultValue={p.name}
                onChange={(e) => onChangeField(p.id, "name", e.target.value)}
                aria-label="Product name"
              />
              <input
                type="text"
                defaultValue={p.price}
                onChange={(e) => onChangeField(p.id, "price", e.target.value)}
                aria-label="Product price"
              />
              <input
                type="text"
                defaultValue={String(p.stock)}
                onChange={(e) => onChangeField(p.id, "stock", e.target.value)}
                aria-label="Product stock"
              />
              <textarea
                defaultValue={p.description}
                onChange={(e) =>
                  onChangeField(p.id, "description", e.target.value)
                }
                aria-label="Product description"
              />
              {errors[p.id] && <p className="error">{errors[p.id]}</p>}
              <button
                onClick={() => save(p)}
                disabled={saving[p.id]}
                aria-busy={saving[p.id]}
              >
                {saving[p.id] ? "Saving..." : "Save"}
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
