import DOMPurify from "dompurify";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { createOrder, getProduct } from "../api";
import { useCart } from "../state/CartContext";
import type { Product } from "../types";

export default function ProductDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { add } = useCart();
  const [product, setProduct] = useState<Product | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [buying, setBuying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    getProduct(id)
      .then(setProduct)
      .catch((err) => console.error(err));
  }, [id]);

  const sanitizedDescription = useMemo(() => {
    if (!product) return "";

    // Product descriptions can contain limited rich HTML, but must be sanitized before rendering.
    return DOMPurify.sanitize(product.description);
  }, [product]);

  if (!product) return <p>Loading...</p>;

  const canPurchase =
    product.stock > 0 && quantity > 0 && quantity <= product.stock;

  function updateQuantity(value: number) {
    if (!product || !Number.isFinite(value)) return;

    // Clamp client input for UX; the backend still enforces stock/quantity integrity.
    setQuantity(Math.min(Math.max(Math.trunc(value), 1), product.stock || 1));
  }

  async function buyNow() {
    if (!product || !canPurchase || buying) return;

    setBuying(true);
    setError(null);

    try {
      const order = await createOrder({
        customerId: "customer_001",
        items: [{ productId: product.id, quantity }],
        totalAmount: parseFloat(product.price) * quantity,
      });
      navigate(`/orders/${order.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to create order");
    } finally {
      setBuying(false);
    }
  }

  return (
    <div className="page">
      <h1>{product.name}</h1>
      <p className="sku">{product.sku}</p>
      <div
        className="description"
        dangerouslySetInnerHTML={{ __html: sanitizedDescription }}
      />
      <p className="price">${product.price}</p>
      <p className="stock">
        {product.stock > 0 ? `${product.stock} in stock` : "Out of stock"}
      </p>
      <div className="qty-row">
        <input
          type="number"
          min={1}
          max={Math.max(product.stock, 1)}
          value={quantity}
          onChange={(e) => updateQuantity(Number(e.target.value))}
        />
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="actions">
        <button disabled={!canPurchase} onClick={() => add(product, quantity)}>
          Add to cart
        </button>
        <button
          disabled={!canPurchase || buying}
          onClick={buyNow}
          className="primary"
        >
          {buying ? "Creating order..." : "Buy now"}
        </button>
      </div>
    </div>
  );
}
