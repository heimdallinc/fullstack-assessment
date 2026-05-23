import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import DOMPurify from "dompurify";
import { createOrder, getProduct } from "../api";
import { useCart } from "../state/CartContext";
import type { Product } from "../types";

export default function ProductDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { add } = useCart();
  const [product, setProduct] = useState<Product | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    getProduct(id)
      .then(setProduct)
      .catch((err) => setError(err.message));
  }, [id]);

  if (error) return <p className="error">Error: {error}</p>;
  if (!product) return <p>Loading...</p>;

  async function buyNow() {
    if (!product || loading) return;
    setLoading(true);
    setError(null);
    try {
      const order = await createOrder({
        customerId: "customer_001",
        items: [{ productId: product.id, quantity }],
        // NOTE: totalAmount is sent for API compatibility but the server
        // recomputes it server-side — this value is not trusted by the backend.
        totalAmount: parseFloat(product.price) * quantity,
      });
      navigate(`/orders/${order.id}`);
    } catch (err: any) {
      setError(err.message || "Failed to place order");
    } finally {
      setLoading(false);
    }
  }

  // FIX: product.description was rendered with dangerouslySetInnerHTML without
  // sanitization — a stored XSS vector. An attacker who can set a product's
  // description (admin API was unauthenticated) could inject arbitrary scripts.
  // DOMPurify strips all executable content before rendering.
  const safeDescription = DOMPurify.sanitize(product.description);

  return (
    <div className="page">
      <h1>{product.name}</h1>
      <p className="sku">{product.sku}</p>
      {/* FIX: DOMPurify-sanitized before rendering */}
      <div
        className="description"
        dangerouslySetInnerHTML={{ __html: safeDescription }}
      />
      <p className="price">${product.price}</p>
      <p className="stock">
        {product.stock > 0 ? `${product.stock} in stock` : "Out of stock"}
      </p>
      {error && <p className="error">{error}</p>}
      <div className="qty-row">
        <input
          type="number"
          min={1}
          max={product.stock}
          value={quantity}
          onChange={(e) => setQuantity(Number(e.target.value))}
          aria-label="Quantity"
        />
      </div>
      <div className="actions">
        <button onClick={() => add(product, quantity)} disabled={product.stock === 0}>
          Add to cart
        </button>
        <button
          onClick={buyNow}
          className="primary"
          disabled={loading || product.stock === 0}
          aria-busy={loading}
        >
          {loading ? "Placing order..." : "Buy now"}
        </button>
      </div>
    </div>
  );
}
