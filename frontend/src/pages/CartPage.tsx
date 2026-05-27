import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useCart } from "../state/CartContext";
import { createOrder } from "../api";

export default function CartPage() {
  const { items, total, remove, clear } = useCart();
  const navigate = useNavigate();
  const [checkingOut, setCheckingOut] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function checkout() {
    if (checkingOut || items.length === 0) return; // guard double-submit
    setCheckingOut(true);
    setError(null);
    try {
      // totalAmount is computed server-side; the cart total below is for
      // display only and is not trusted for pricing.
      const order = await createOrder({
        customerId: "customer_001",
        items: items.map((i) => ({
          productId: i.productId,
          quantity: i.quantity,
        })),
      });
      clear();
      navigate(`/orders/${order.id}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCheckingOut(false);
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

      {error && (
        <p role="alert" aria-live="assertive" style={{ color: "#721c24" }}>
          {error}
        </p>
      )}

      <button className="primary" onClick={checkout} disabled={checkingOut}>
        {checkingOut ? "Placing order..." : "Checkout"}
      </button>
    </div>
  );
}