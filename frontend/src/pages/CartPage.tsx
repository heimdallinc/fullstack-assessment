import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useCart } from "../state/CartContext";
import { createOrder } from "../api";

export default function CartPage() {
  const { items, total, remove, clear } = useCart();
  const navigate = useNavigate();
  // FIX: Track loading and error state — previously checkout had no loading state
  // and no error handling, so users could double-submit and errors were silent.
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function checkout() {
    if (items.length === 0 || loading) return;
    setLoading(true);
    setError(null);
    try {
      const order = await createOrder({
        customerId: "customer_001",
        items: items.map((i) => ({
          productId: i.productId,
          quantity: i.quantity,
        })),
        // totalAmount is recomputed server-side; this is sent for API compat only.
        totalAmount: total,
      });
      // FIX: Clear cart only AFTER successful order creation.
      // Previously the cart was cleared before navigate(), so a navigation
      // failure or bad response would silently wipe the user's cart.
      clear();
      navigate(`/orders/${order.id}`);
    } catch (err: any) {
      // FIX: Show the error to the user instead of swallowing it
      setError(err.message || "Failed to place order. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  if (items.length === 0) {
    return (
      <div className="page">
        <h1>Cart</h1>
        <p>Your cart is empty.</p>
      </div>
    );
  }

  return (
    <div className="page">
      <h1>Cart</h1>
      <ul className="cart-list">
        {items.map((item) => (
          // FIX: Use productId as key instead of array index —
          // index keys cause rendering bugs when items are removed mid-list.
          <li key={item.productId} className="cart-item">
            <span>{item.name}</span>
            <span>
              {item.quantity} x ${item.price.toFixed(2)}
            </span>
            <span>${(item.price * item.quantity).toFixed(2)}</span>
            <button onClick={() => remove(item.productId)}>Remove</button>
          </li>
        ))}
      </ul>
      <div className="cart-total">
        <strong>Total:</strong> ${total.toFixed(2)}
      </div>
      {error && <p className="error">{error}</p>}
      {/* FIX: disabled={loading} prevents double-submit */}
      <button className="primary" onClick={checkout} disabled={loading} aria-busy={loading}>
        {loading ? "Placing order..." : "Checkout"}
      </button>
    </div>
  );
}
