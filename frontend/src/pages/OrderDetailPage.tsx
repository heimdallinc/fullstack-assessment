import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { chargeOrder, getOrder } from "../api";
import type { Order } from "../types";

export default function OrderDetailPage() {
  const { id } = useParams();
  const [order, setOrder] = useState<Order | null>(null);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;

    let active = true;

    async function loadOrder() {
      try {
        const data = await getOrder(id!);
        if (active) {
          setOrder(data);
          setError(null);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Unable to load order");
        }
      }
    }

    loadOrder();
    // Polling must be cleaned up on route changes/unmount to avoid stale updates.
    const intervalId = window.setInterval(loadOrder, 2000);

    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [id]);

  if (!order) {
    return (
      <div className="page">
        <p>Loading order...</p>
        {error && <p role="alert">{error}</p>}
      </div>
    );
  }

  async function pay() {
    if (!order || paying) return;

    setPaying(true);
    setError(null);

    try {
      // One key per click lets backend safely dedupe retries for this payment attempt.
      const idempotencyKey = crypto.randomUUID();
      const result = await chargeOrder(order.id, idempotencyKey);
      setOrder(result.order);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to charge order");
    } finally {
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
      {error && <p role="alert">{error}</p>}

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

      {order.status === "PENDING" && (
        <button className="primary" onClick={pay} disabled={paying}>
          {paying ? "Charging..." : "Pay now"}
        </button>
      )}
    </div>
  );
}
