import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { chargeOrder, getOrder } from "../api";
import type { Order } from "../types";

export default function OrderDetailPage() {
  const { id } = useParams();
  const [order, setOrder] = useState<Order | null>(null);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // FIX: Track interval ref so we can clear it on unmount
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!id) return;

    getOrder(id).then(setOrder).catch((err) => setError(err.message));

    // FIX: setInterval was never cleared — when the component unmounted,
    // the interval kept firing, calling setOrder on the unmounted component.
    // This caused memory leaks and React state-update-on-unmounted-component
    // warnings. Now we store the ref and return a cleanup function.
    intervalRef.current = setInterval(() => {
      getOrder(id)
        .then((o) => {
          setOrder(o);
          // Stop polling once order is no longer pending
          if (o.status !== "PENDING" && intervalRef.current) {
            clearInterval(intervalRef.current);
          }
        })
        .catch(() => {
          // Silently ignore poll errors — don't overwrite a displayed order
        });
    }, 2000);

    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [id]);

  if (!order && !error) return <p>Loading order...</p>;
  if (error) return <p className="error">Error: {error}</p>;
  if (!order) return null;

  async function pay() {
    // FIX: Guard against double-submit — button is disabled while paying
    if (paying) return;
    setPaying(true);
    setError(null);
    try {
      const result = await chargeOrder(order!.id);
      setOrder(result.order);
    } catch (err: any) {
      // FIX: Previously if chargeOrder threw, paying was never reset to false —
      // the button was stuck in "Charging..." forever with no error shown.
      setError(err.message || "Payment failed. Please try again.");
    } finally {
      // FIX: Always reset paying state, success or failure
      setPaying(false);
    }
  }

  return (
    <div className="page">
      <h1>Order #{order.id}</h1>
      <p>
        Status: <span className={`status ${order.status}`}>{order.status}</span>
      </p>
      <p>Total: ${order.totalAmount}</p>

      <h2>Items</h2>
      <ul>
        {(order.items || []).map((item, idx) => (
          <li key={idx}>
            {item.name} x {item.quantity} @ ${item.unitPrice}
          </li>
        ))}
      </ul>

      <h2>Payments</h2>
      {(order.payments || []).length === 0 && <p>No payments yet.</p>}
      <ul>
        {(order.payments || []).map((p, idx) => (
          <li key={idx}>
            {p.status} - ${p.amount} ({p.providerTxnId})
          </li>
        ))}
      </ul>

      {error && <p className="error">{error}</p>}

      {order.status === "PENDING" && (
        // FIX: disabled={paying} prevents multiple clicks / double-charge
        <button className="primary" onClick={pay} disabled={paying} aria-busy={paying}>
          {paying ? "Charging..." : "Pay now"}
        </button>
      )}
    </div>
  );
}
