import { useEffect, useState } from "react";
import { io as createSocket } from "socket.io-client";
import {
  listOrdersAdmin,
  listProducts,
  updateProductAdmin,
  createProductAdmin,
  deleteProductAdmin,
} from "../api";
import type { Order, Product } from "../types";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:3000";

export default function AdminPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [editing, setEditing] = useState<Record<number, Partial<Product>>>({});
  const [newProduct, setNewProduct] = useState({
    sku: "",
    name: "",
    description: "",
    price: 0,
    stock: 0,
  });
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    listOrdersAdmin().then(setOrders);
    listProducts().then(setProducts);

    // Socket.io for real-time updates
    const socket = createSocket(API_URL, {
      transports: ["websocket", "polling"],
      autoConnect: true,
    });

    socket.on("product:updated", (payload) => {
      if (payload.action === "created") {
        setProducts((current) => [...current, payload.product]);
      } else if (payload.action === "updated") {
        setProducts((current) =>
          current.map((p) =>
            p.id === payload.product.id ? payload.product : p,
          ),
        );
      } else if (payload.action === "deleted") {
        setProducts((current) =>
          current.filter((p) => p.id !== payload.productId),
        );
      }
    });

    return () => {
      socket.off("product:updated");
      socket.disconnect();
    };
  }, []);

  function onChangeField(id: number, field: keyof Product, value: string) {
    setEditing((prev) => ({
      ...prev,
      [id]: { ...prev[id], [field]: value },
    }));
  }

  async function save(p: Product) {
    const draft = editing[p.id] || {};

    // Build the update payload with only the changed fields
    const updateData: {
      price?: number;
      stock?: number;
      description?: string;
      name?: string;
    } = {};

    if (draft.price !== undefined && draft.price !== p.price) {
      updateData.price = Number(draft.price);
    }
    if (draft.stock !== undefined && draft.stock !== p.stock) {
      updateData.stock = Number(draft.stock);
    }
    if (
      draft.description !== undefined &&
      draft.description !== p.description
    ) {
      updateData.description = draft.description;
    }
    if (draft.name !== undefined && draft.name !== p.name) {
      updateData.name = draft.name;
    }

    // If no fields changed, skip the update
    if (Object.keys(updateData).length === 0) {
      console.log("[AdminPage] No changes detected, skipping update");
      setEditing((prev) => {
        const newEditing = { ...prev };
        delete newEditing[p.id];
        return newEditing;
      });
      return;
    }

    console.log("[AdminPage] Sending update payload:", updateData);

    // Optimistically update the UI
    setProducts((current) =>
      current.map((it) =>
        it.id === p.id
          ? {
              ...it,
              ...updateData,
              price: String(updateData.price ?? it.price),
            }
          : it,
      ),
    );

    try {
      await updateProductAdmin(p.id, updateData);
      // Clear editing state after successful update
      setEditing((prev) => {
        const newEditing = { ...prev };
        delete newEditing[p.id];
        return newEditing;
      });
    } catch (err) {
      console.error("Failed to update product:", err);
      alert("Failed to update product");
      // Reload products on error
      listProducts().then(setProducts);
    }
  }

  async function handleCreateProduct() {
    if (!newProduct.sku || !newProduct.name) {
      alert("SKU and name are required");
      return;
    }

    const productPayload = {
      sku: newProduct.sku,
      name: newProduct.name,
      description: newProduct.description,
      price: Number(newProduct.price),
      stock: Number(newProduct.stock),
    };
    console.log("[AdminPage] Sending create product request:", productPayload);

    setCreating(true);
    try {
      await createProductAdmin(productPayload);
      // Clear form after successful creation
      setNewProduct({
        sku: "",
        name: "",
        description: "",
        price: 0,
        stock: 0,
      });
    } catch (err) {
      console.error("Failed to create product:", err);
      alert("Failed to create product");
    } finally {
      setCreating(false);
    }
  }

  async function handleDeleteProduct(id: number) {
    if (!confirm("Are you sure you want to delete this product?")) {
      return;
    }

    try {
      await deleteProductAdmin(id);
    } catch (err) {
      console.error("Failed to delete product:", err);
      alert("Failed to delete product");
      // Reload products in case of error
      listProducts().then(setProducts);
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

      <section>
        <h2>Products</h2>

        {/* Create Product Form - matches admin-product grid structure */}
        <div className="admin-product create-form">
          <input
            type="text"
            placeholder="SKU"
            value={newProduct.sku}
            onChange={(e) =>
              setNewProduct((prev) => ({ ...prev, sku: e.target.value }))
            }
          />
          <input
            type="text"
            placeholder="Name"
            value={newProduct.name}
            onChange={(e) =>
              setNewProduct((prev) => ({ ...prev, name: e.target.value }))
            }
          />
          <input
            type="number"
            placeholder="Price"
            value={newProduct.price || ""}
            onChange={(e) =>
              setNewProduct((prev) => ({
                ...prev,
                price: Number(e.target.value) || 0,
              }))
            }
          />
          <input
            type="number"
            placeholder="Stock"
            value={newProduct.stock || ""}
            onChange={(e) =>
              setNewProduct((prev) => ({
                ...prev,
                stock: Number(e.target.value) || 0,
              }))
            }
          />
          <textarea
            placeholder="Description"
            value={newProduct.description}
            onChange={(e) =>
              setNewProduct((prev) => ({
                ...prev,
                description: e.target.value,
              }))
            }
          />
          <button onClick={handleCreateProduct} disabled={creating}>
            {creating ? "..." : "Create"}
          </button>
        </div>

        {/* Existing Products List */}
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
              <button onClick={() => save(p)}>Save</button>
              <button
                onClick={() => handleDeleteProduct(p.id)}
                className="delete"
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
