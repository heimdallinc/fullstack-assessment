import { useAdmin } from "../contexts/AdminContext";

export default function AdminPage() {
  const {
    orders,
    products,
    newProduct,
    creating,
    onChangeField,
    save,
    handleCreateProduct,
    handleDeleteProduct,
    updateNewProduct,
    loading,
    error,
  } = useAdmin();

  if (loading) return <p>Loading admin data...</p>;
  if (error) return <p className="error">{error}</p>;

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
            onChange={(e) => updateNewProduct("sku", e.target.value)}
          />
          <input
            type="text"
            placeholder="Name"
            value={newProduct.name}
            onChange={(e) => updateNewProduct("name", e.target.value)}
          />
          <input
            type="number"
            placeholder="Price"
            value={newProduct.price || ""}
            onChange={(e) =>
              updateNewProduct("price", Number(e.target.value) || 0)
            }
          />
          <input
            type="number"
            placeholder="Stock"
            value={newProduct.stock || ""}
            onChange={(e) =>
              updateNewProduct("stock", Number(e.target.value) || 0)
            }
          />
          <textarea
            placeholder="Description"
            value={newProduct.description}
            onChange={(e) => updateNewProduct("description", e.target.value)}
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
