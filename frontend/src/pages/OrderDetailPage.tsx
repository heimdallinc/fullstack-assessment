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
    let cancelled = false;

    async function refresh() {
      try {
        const data = id ? await getOrder(id) : null;
        if (!cancelled) setOrder(data);
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      }
    }
    refresh();

    const handle = setInterval(() => {
      // stop polling once the order reaches a terminal state
      setOrder((prev: Order | null) => {
        if (prev && prev.status !== "PENDING") {
          clearInterval(handle);
          return prev;
        }
        refresh();
        return prev;
      });
    }, 2000);

    return () => {
      cancelled = true;
      clearInterval(handle);
    };
  }, [id]);

  if (!order) return <p>Loading order...</p>;

  async function pay() {
    if (paying || !order) return; // guard double-submit
    setPaying(true);
    setError(null);
    try {
      const result = await chargeOrder(order.id);
      setOrder(result.order);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPaying(false); // always reset, even on failure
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
        {(order.items || []).map((item) => (
          <li key={item.productId}>
            {item.name} x {item.quantity} @ ${item.unitPrice}
          </li>
        ))}
      </ul>

      <h2>Payments</h2>
      {(order.payments || []).length === 0 && <p>No payments yet.</p>}
      <ul>
        {(order.payments || []).map((p) => (
          <li key={p.id}>
            {p.status} - ${p.amount} ({p.providerTxnId})
          </li>
        ))}
      </ul>

      {order.status === "PENDING" && (
        <button className="primary" onClick={pay}>
          {paying ? "Charging..." : "Pay now"}
        </button>
      )}
    </div>
  );
}
