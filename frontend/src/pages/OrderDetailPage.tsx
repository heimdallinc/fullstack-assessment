import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { chargeOrder, getOrder } from "../api";
import type { Order } from "../types";

export default function OrderDetailPage() {
  const { id } = useParams();

  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState(false);

  const timeoutRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  async function fetchOrder(orderId: string) {
    const data = await getOrder(orderId);

    if (!mountedRef.current) return;

    setOrder(data);
    setLoading(false);

    return data;
  }

  function poll(orderId: string) {
    timeoutRef.current = window.setTimeout(async () => {
      try {
        const data = await getOrder(orderId);

        if (!mountedRef.current) return;

        setOrder(data);

        // stop condition
        if (data.status === "PENDING") {
          poll(orderId); // continue polling
        }
      } catch (err) {
        console.error(err);

        // retry even on error
        poll(orderId);
      }
    }, 2000);
  }

  useEffect(() => {
    if (!id) return;

    mountedRef.current = true;

    fetchOrder(id).then((data) => {
      if (data?.status === "PENDING") {
        poll(id);
      }
    });

    return () => {
      mountedRef.current = false;

      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, [id]);

  async function pay() {
    if (!order || paying || order.status !== "PENDING") return;

    setPaying(true);

    try {
      const result = await chargeOrder(order.id);

      if (!mountedRef.current) return;

      setOrder(result.order);
    } finally {
      if (mountedRef.current) setPaying(false);
    }
  }

  if (loading || !order) {
    return <p>Loading order...</p>;
  }

  return (
    <div className="page">
      <h1>Order #{order.id}</h1>

      <p>
        Status: <span className={`status ${order.status}`}>
          {order.status}
        </span>
      </p>

      <p>Total: ${order.totalAmount}</p>

      <h2>Items</h2>
      <ul>
        {(order.items ?? []).map((item) => (
          <li key={item.productId}>
            {item.name} × {item.quantity} @ ${item.unitPrice}
          </li>
        ))}
      </ul>

      <h2>Payments</h2>

      {(order.payments ?? []).length === 0 && (
        <p>No payments yet.</p>
      )}

      <ul>
        {(order.payments ?? []).map((p) => (
          <li key={p.id ?? p.providerTxnId}>
            {p.status} - ${p.amount} ({p.providerTxnId})
          </li>
        ))}
      </ul>

      {order.status === "PENDING" && (
        <button onClick={pay} disabled={paying}>
          {paying ? "Charging..." : "Pay now"}
        </button>
      )}
    </div>
  );
}