import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { createOrder, getProduct } from "../api";
import { useCart } from "../state/CartContext";
import type { Product } from "../types";

export default function ProductDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { add } = useCart();
  const [product, setProduct] = useState<Product | null>(null);
  const [quantity, setQuantity] = useState(1); // committed numeric value
  const [qtyInput, setQtyInput] = useState("1"); // raw text shown while typing
  const [buying, setBuying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let active = true;
    getProduct(id)
      .then((p) => {
        if (active) setProduct(p);
      })
      .catch((err) => {
        if (active) setError((err as Error).message);
      });
    return () => {
      active = false; // drop response if the id changed / component unmounted
    };
  }, [id]);

  if (error && !product) return <p role="alert">{error}</p>;
  if (!product) return <p>Loading...</p>;

  function onQtyChange(raw: string) {
    // Let the field hold transient text (including empty) so typing multi-digit
    // numbers or clearing the field is not fought by an eager clamp.
    setQtyInput(raw);
    const n = Number(raw);
    if (Number.isFinite(n) && n >= 1) {
      // Commit a valid integer, capped at available stock.
      setQuantity(Math.min(Math.floor(n), product!.stock));
    }
  }

  function onQtyBlur() {
    // Normalize on blur: clamp into [1, stock] and sync the displayed text.
    const clamped = Math.max(1, Math.min(quantity, product!.stock));
    setQuantity(clamped);
    setQtyInput(String(clamped));
  }

  async function buyNow() {
    if (buying || !product) return; // guard double-submit
    setBuying(true);
    setError(null);
    try {
      // totalAmount is computed server-side from product prices; not sent here.
      const order = await createOrder({
        customerId: "customer_001",
        items: [{ productId: product.id, quantity }],
      });
      navigate(`/orders/${order.id}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBuying(false);
    }
  }

  return (
    <div className="page">
      <h1>{product.name}</h1>
      <p className="sku">{product.sku}</p>

      {/* Render description as text. React escapes by default, preventing
          stored XSS from untrusted product descriptions. */}
      <p className="description">{product.description}</p>

      <p className="price">${product.price}</p>
      <p className="stock">
        {product.stock > 0 ? `${product.stock} in stock` : "Out of stock"}
      </p>

      <div className="qty-row">
        <label>
          <span>Quantity</span>
          <input
            type="number"
            min={1}
            max={product.stock}
            value={qtyInput}
            disabled={product.stock <= 0}
            onChange={(e) => onQtyChange(e.target.value)}
            onBlur={onQtyBlur}
          />
        </label>
      </div>

      {error && (
        <p role="alert" aria-live="assertive" style={{ color: "#721c24" }}>
          {error}
        </p>
      )}

      <div className="actions">
        <button
          onClick={() => add(product, quantity)}
          disabled={product.stock <= 0}
        >
          Add to cart
        </button>
        <button
          onClick={buyNow}
          disabled={buying || product.stock <= 0}
        >
          {buying ? "Processing..." : "Buy now"}
        </button>
      </div>
    </div>
  );
}