import { useEffect, useState } from "react";
import {
  listOrdersAdmin,
  listProducts,
  updateProductAdmin,
} from "../api";
import type { Order, Product } from "../types";
import { Link } from "react-router-dom";

export default function AdminPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [editing, setEditing] = useState<Record<number, Partial<Product>>>({});
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<number | null>(null);

  useEffect(() => {
    let mounted = true;

    async function loadAdminData() {
      setLoading(true);

      try {
        const [ordersData, productsData] = await Promise.all([
          listOrdersAdmin(),
          listProducts(),
        ]);

        if (!mounted) return;

        setOrders(ordersData);
        setProducts(productsData);
      } catch (error) {
        console.error(error);
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    }

    loadAdminData();

    return () => {
      mounted = false;
    };
  }, []);

  function onChangeField(
    id: number,
    field: keyof Product,
    value: string
  ) {
    setEditing((prev) => ({
      ...prev,
      [id]: {
        ...prev[id],
        [field]: value,
      },
    }));
  }

  async function save(product: Product) {
    const draft = editing[product.id];
    if (!draft || savingId === product.id) return;

    const previousProducts = products;
    setSavingId(product.id);

    // optimistic UI update
    setProducts((current) =>
      current.map((item) =>
        item.id === product.id
          ? {
              ...item,
              ...draft,
              price:
                draft.price !== undefined
                  ? String(draft.price)
                  : item.price,
              stock:
                draft.stock !== undefined
                  ? Number(draft.stock)
                  : item.stock,
            }
          : item
      )
    );

    try {
      await updateProductAdmin(product.id, {
        name: draft.name as string | undefined,
        description:
          draft.description as string | undefined,
        price:
          draft.price !== undefined
            ? Number(draft.price)
            : undefined,
        stock:
          draft.stock !== undefined
            ? Number(draft.stock)
            : undefined,
      });

      // clear local draft after successful save
      setEditing((prev) => {
        const next = { ...prev };
        delete next[product.id];
        return next;
      });
    } catch (error) {
      console.error(error);

      // rollback optimistic update
      setProducts(previousProducts);
    } finally {
      setSavingId(null);
    }
  }

  if (loading) {
    return <p>Loading admin data...</p>;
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
        {orders.map((order) => (
          <tr key={order.id} className="order-link">
            <td>
              <Link to={`/orders/${order.id}`} className="order-link">
                {order.id}
              </Link>
            </td>

            <td>
              <Link to={`/orders/${order.id}`} className="order-link">
                {order.customerId}
              </Link>
            </td>

            <td>
              <Link to={`/orders/${order.id}`} className="order-link">
                ${order.totalAmount}
              </Link>
            </td>

            <td>
              <Link to={`/orders/${order.id}`} className="order-link">
                {order.status}
              </Link>
            </td>

            <td>
              <Link to={`/orders/${order.id}`} className="order-link">
                {new Date(order.createdAt).toLocaleString()}
              </Link>
            </td>
          </tr>
        ))}
      </tbody>
        </table>
      </section>

      <section>
        <h2>Products</h2>

        <ul className="admin-products">
          {!products.length ? products.map((product) => {
            const draft = editing[product.id] || {};

            return (
              <li
                key={product.id}
                className="admin-product"
              >
                <input
                  type="text"
                  value={draft.name ?? product.name}
                  onChange={(e) =>
                    onChangeField(
                      product.id,
                      "name",
                      e.target.value
                    )
                  }
                />

                <input
                  type="text"
                  value={
                    draft.price ?? String(product.price)
                  }
                  onChange={(e) =>
                    onChangeField(
                      product.id,
                      "price",
                      e.target.value
                    )
                  }
                />

                <input
                  type="text"
                  value={
                    draft.stock ??
                    String(product.stock)
                  }
                  onChange={(e) =>
                    onChangeField(
                      product.id,
                      "stock",
                      e.target.value
                    )
                  }
                />

                <textarea
                  value={
                    draft.description ??
                    product.description
                  }
                  onChange={(e) =>
                    onChangeField(
                      product.id,
                      "description",
                      e.target.value
                    )
                  }
                />

                <button
                  onClick={() => save(product)}
                  disabled={
                    savingId === product.id
                  }
                >
                  {savingId === product.id
                    ? "Saving..."
                    : "Save"}
                </button>
              </li>
            );
          }) : <p>No products found.</p>}
        </ul>
      </section>
    </div>
  );
}