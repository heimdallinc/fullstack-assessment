import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { listProducts } from "../api";
import type { Product } from "../types";

export default function ProductsPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const data = await listProducts(q);
      setProducts(data);
    } catch (err) {
      console.error(err);
    }
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="page">
      <h1>Products</h1>
      <div className="toolbar">
        <input
          type="text"
          value={q}
          placeholder="Search products"
          onChange={(e) => {
            setQ(e.target.value);
            load();
          }}
        />
      </div>
      {loading && <p>Loading...</p>}
      <ul className="product-grid">
        {products.map((p) => (
          <li
            key={p.id}
            className={`product-card ${p.stock === 0 ? "out-of-stock" : ""}`}
          >
            {p.stock === 0 ? (
              <div>
                <h3>{p.name}</h3>
                <p className="sku">{p.sku}</p>
                <p className="price">${p.price}</p>
                <p className="stock" aria-disabled="true">
                  Out of stock
                </p>
              </div>
            ) : (
              <Link to={`/products/${p.id}`}>
                <h3>{p.name}</h3>
                <p className="sku">{p.sku}</p>
                <p className="price">${p.price}</p>
                <p className="stock">{p.stock} in stock</p>
              </Link>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
