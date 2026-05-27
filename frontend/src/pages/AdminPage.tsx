import { useEffect, useRef, useState } from "react";
import {
  createProductAdmin,
  listOrdersAdmin,
  listProducts,
  updateProductAdmin,
} from "../api";
import type { Order, Product } from "../types";

const EMPTY_NEW_PRODUCT = {
  sku: "",
  name: "",
  description: "",
  price: "",
  stock: "",
};

function sanitizeText(value: string) {
  return value.replace(/[<>]/g, "").replace(/\s+/g, " ").trimStart();
}

function sanitizeSku(value: string) {
  return value
    .toUpperCase()
    .replace(/[^A-Z0-9-_]/g, "")
    .trim();
}

function sanitizePrice(value: string) {
  const cleaned = value.replace(/[^\d.]/g, "");

  const parts = cleaned.split(".");

  if (parts.length <= 2) return cleaned;

  return `${parts[0]}.${parts.slice(1).join("")}`;
}

function sanitizeStock(value: string) {
  return value.replace(/[^\d]/g, "");
}

function getSuggestedSku(products: Product[]) {
  if (!products.length) return "PR-001";

  let max = 0;

  for (const product of products) {
    const match = product.sku?.match(/(\d+)$/);

    if (!match) continue;

    const num = Number(match[1]);

    if (num > max) {
      max = num;
    }
  }

  return `PR-${String(max + 1).padStart(3, "0")}`;
}

export default function AdminPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [editing, setEditing] = useState<Record<number, Partial<Product>>>({});
  const [editableRow, setEditableRow] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [newProduct, setNewProduct] = useState({ ...EMPTY_NEW_PRODUCT });
  const [creating, setCreating] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [hintRow, setHintRow] = useState<number | null>(null);

  const firstFieldRef = useRef<HTMLInputElement | null>(null);
  const hintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Per-row DOM refs so we can detect clicks outside the editing row.
  const rowRefs = useRef<Record<number, HTMLDivElement | null>>({});

  useEffect(() => {
    listOrdersAdmin()
      .then(setOrders)
      .catch((e) => setError(e.message));

    listProducts()
      .then(setProducts)
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    if (!modalOpen) return;

    firstFieldRef.current?.focus();

    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !creating) {
        closeModal();
      }
    }

    document.addEventListener("keydown", onKey);

    return () => document.removeEventListener("keydown", onKey);
  }, [modalOpen, creating]);

  // Clear any pending hint timer when the component unmounts so it cannot
  // fire setState after teardown.
  useEffect(() => {
    return () => {
      if (hintTimer.current) clearTimeout(hintTimer.current);
    };
  }, []);

  // Click-outside: when a row is editable, a mousedown anywhere outside it
  // locks the row back to read-only. The draft in `editing` is left intact, so
  // Save stays active if changes were made.
  useEffect(() => {
    if (editableRow === null) return;
    const id = editableRow;

    function onDown(e: MouseEvent) {
      const el = rowRefs.current[id];
      if (el && !el.contains(e.target as Node)) {
        setEditableRow((cur) => (cur === id ? null : cur));
      }
    }

    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [editableRow]);

  // Show the "double-click to edit" hint for a row when its (read-only) input
  // is clicked, then auto-hide after 2 seconds.
  function showEditHint(id: number) {
    if (editableRow === id) return; // already editing, no hint needed
    setHintRow(id);
    if (hintTimer.current) clearTimeout(hintTimer.current);
    hintTimer.current = setTimeout(() => setHintRow(null), 2000);
  }

  // A row is "dirty" if it has at least one pending field change recorded.
  function isDirty(id: number) {
    const draft = editing[id];
    return !!draft && Object.keys(draft).length > 0;
  }

  function openModal() {
    setNewProduct({
      ...EMPTY_NEW_PRODUCT,
      sku: getSuggestedSku(products),
    });

    setModalError(null);
    setModalOpen(true);
  }

  function closeModal() {
    if (creating) return;

    setModalOpen(false);
  }

  // Enabling a row implicitly disables any other editable row (only one at a
  // time), since editableRow holds a single id.
  function enableEdit(id: number) {
    setHintRow(null);
    setEditableRow(id);
  }

  function sanitizeField(field: string, value: string) {
    switch (field) {
      case "sku":
        return sanitizeSku(value);

      case "name":
        return sanitizeText(value);

      case "description":
        return sanitizeText(value);

      case "price":
        return sanitizePrice(value);

      case "stock":
        return sanitizeStock(value);

      default:
        return value;
    }
  }

function onChangeField(id: number, field: keyof Product, value: string) {
  const sanitized = sanitizeField(field, value);
  const original = products.find((p) => p.id === id);

  setEditing((prev) => {
    const nextDraft: Partial<Product> = {
      ...prev[id],
      [field]: sanitized,
    };

    if (original) {
      const originalValue = original[field];

      if (String(originalValue) === String(sanitized)) {
        delete nextDraft[field];
      }
    }

    return { ...prev, [id]: nextDraft };
  });
}
  function onChangeNew(field: keyof typeof newProduct, value: string) {
    const sanitized = sanitizeField(field, value);

    setNewProduct((prev) => ({
      ...prev,
      [field]: sanitized,
    }));
  }

  async function save(p: Product) {
    const draft = editing[p.id] || {};

    // Nothing actually changed — ignore (button should be disabled anyway).
    if (Object.keys(draft).length === 0) return;

    const previousProducts = products;

    setError(null);

    setProducts((current) =>
      current.map((item) => (item.id === p.id ? { ...item, ...draft } : item)),
    );

    try {
      const updated = await updateProductAdmin(p.id, {
        price: draft.price !== undefined ? Number(draft.price) : undefined,

        stock: draft.stock !== undefined ? Number(draft.stock) : undefined,

        description:
          draft.description !== undefined
            ? sanitizeText(String(draft.description))
            : undefined,

        name:
          draft.name !== undefined
            ? sanitizeText(String(draft.name))
            : undefined,
      });

      setProducts((current) =>
        current.map((item) => (item.id === p.id ? updated : item)),
      );

      // Clear the draft so the row is no longer dirty and Save deactivates.
      setEditing((prev) => {
        const next = { ...prev };
        delete next[p.id];
        return next;
      });

      setEditableRow((cur) => (cur === p.id ? null : cur));
    } catch (e) {
      setProducts(previousProducts);

      setError(`Save failed: ${(e as Error).message}`);
    }
  }

  async function addProduct() {
    if (creating) return;

    setModalError(null);

    const sku = sanitizeSku(newProduct.sku);

    const name = sanitizeText(newProduct.name);

    const description = sanitizeText(newProduct.description);

    const price = Number(newProduct.price);

    const stock = Number(newProduct.stock);

    if (!sku || !name) {
      setModalError("SKU and name are required.");
      return;
    }

    if (!Number.isFinite(price) || price <= 0) {
      setModalError("Price must be greater than 0.");
      return;
    }

    if (!Number.isInteger(stock) || stock < 0) {
      setModalError("Stock must be 0 or more.");
      return;
    }

    setCreating(true);

    try {
      const created = await createProductAdmin({
        sku,
        name,
        description: description || undefined,
        price,
        stock,
      });

      setProducts((current) => [...current, created]);

      setModalOpen(false);
    } catch (e) {
      setModalError(`Create failed: ${(e as Error).message}`);
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="page">
      <h1>Admin</h1>

      {error && (
        <p role="alert" aria-live="assertive" style={{ color: "#721c24" }}>
          {error}
        </p>
      )}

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

      <section className="products-section">
        <div className="products-header">
          <h2>Products</h2>

          <button className="add-btn" onClick={openModal}>
            New product
          </button>
        </div>

        <div className="products-table">
          <div className="products-table-head">
            <span>Name</span>
            <span>Price</span>
            <span>Stock</span>
            <span>Description</span>
            <span></span>
          </div>

          <div className="admin-products">
            {products.map((p) => {
              const editable = editableRow === p.id;
              const dirty = isDirty(p.id);

              return (
                <div
                  key={p.id}
                  className="admin-product"
                  ref={(el) => {
                    rowRefs.current[p.id] = el;
                  }}
                  onDoubleClick={() => enableEdit(p.id)}
                >
                  <input
                    type="text"
                    readOnly={!editable}
                    defaultValue={p.name}
                    onClick={() => showEditHint(p.id)}
                    onChange={(e) => onChangeField(p.id, "name", e.target.value)}
                  />

                  <input
                    type="text"
                    readOnly={!editable}
                    defaultValue={String(p.price)}
                    onClick={() => showEditHint(p.id)}
                    onChange={(e) =>
                      onChangeField(p.id, "price", e.target.value)
                    }
                  />

                  <input
                    type="text"
                    readOnly={!editable}
                    defaultValue={String(p.stock)}
                    onClick={() => showEditHint(p.id)}
                    onChange={(e) =>
                      onChangeField(p.id, "stock", e.target.value)
                    }
                  />

                  <textarea
                    readOnly={!editable}
                    defaultValue={p.description}
                    onClick={() => showEditHint(p.id)}
                    onChange={(e) =>
                      onChangeField(p.id, "description", e.target.value)
                    }
                  />

                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "8px",
                      position: "relative",
                    }}
                  >
                    <button onClick={() => save(p)} disabled={!dirty}>
                      Save
                    </button>

                    {hintRow === p.id && (
                      <div className="tooltip-box" role="status">
                        Double-click to edit this product's details
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {modalOpen && (
        <div
          className="modal-backdrop"
          onClick={closeModal}
          role="presentation"
        >
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-product-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="add-product-title">Add product</h2>

            {modalError && (
              <p
                role="alert"
                aria-live="assertive"
                style={{ color: "#721c24" }}
              >
                {modalError}
              </p>
            )}

            <div className="modal-form">
              <label>
                <span>SKU</span>

                <input
                  ref={firstFieldRef}
                  type="text"
                  value={newProduct.sku}
                  onChange={(e) => onChangeNew("sku", e.target.value)}
                />
              </label>

              <label>
                <span>Name</span>

                <input
                  type="text"
                  value={newProduct.name}
                  onChange={(e) => onChangeNew("name", e.target.value)}
                />
              </label>

              <label>
                <span>Price</span>

                <input
                  type="text"
                  value={newProduct.price}
                  onChange={(e) => onChangeNew("price", e.target.value)}
                />
              </label>

              <label>
                <span>Stock</span>

                <input
                  type="text"
                  value={newProduct.stock}
                  onChange={(e) => onChangeNew("stock", e.target.value)}
                />
              </label>

              <label>
                <span>Description</span>

                <textarea
                  value={newProduct.description}
                  onChange={(e) => onChangeNew("description", e.target.value)}
                />
              </label>
            </div>

            <div className="modal-actions">
              <button onClick={closeModal} disabled={creating}>
                Cancel
              </button>

              <button
                className="add-btn"
                onClick={addProduct}
                disabled={creating}
              >
                {creating ? "Adding..." : "Add product"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}