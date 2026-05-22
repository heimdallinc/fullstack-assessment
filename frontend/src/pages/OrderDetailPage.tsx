import { useEffect, useMemo } from "react";
import { useParams } from "react-router-dom";
import { useOrder } from "../contexts/OrderContext";

export default function OrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { order, loading, error, isPending, fetchOrder, handleCharge } =
    useOrder();

  // Generate a unique idempotency key for this order once
  const idempotencyKey = useMemo(() => {
    if (!id) return "";
    return `pay-${id}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  }, [id]);

  useEffect(() => {
    if (!id) return;
    fetchOrder(parseInt(id, 10));
  }, [id, fetchOrder]);

  async function pay() {
    if (!idempotencyKey) return;
    await handleCharge(idempotencyKey);
  }

  if (error) return <p className="error">{error}</p>;
  if (loading && !order) return <p>Loading order...</p>;
  if (!order) return <p>Loading order...</p>;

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
          // Use item.id instead of index
          <li key={item.id}>
            {item.name} x {item.quantity} @ ${item.unitPrice}
          </li>
        ))}
      </ul>

      <h2>Payments</h2>
      {(order.payments || []).length === 0 && <p>No payments yet.</p>}
      <ul>
        {(order.payments || []).map((p) => (
          // Use a stable property like txnId or p.id instead of index
          <li key={p.providerTxnId}>
            {p.status} - ${p.amount} ({p.providerTxnId})
          </li>
        ))}
      </ul>

      {order.status === "PENDING" && (
        <button className="primary" disabled={loading} onClick={pay}>
          {loading ? "Charging..." : "Pay now"}
        </button>
      )}
    </div>
  );
}
