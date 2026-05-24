import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { chargeOrder, getOrder } from "../api";
import type { Order } from "../types";

export default function OrderDetailPage() {
  const { id } = useParams();
  const [order, setOrder] = useState<Order | null>(null);
  const [paying, setPaying] = useState(false);

  const [toast, setToast] = useState<{
    message: string;
    type: "success" | "error";
  } | null>(null);

  function showToast(message: string, type: "success" | "error") {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3000);
  }

  useEffect(() => {
    if (!id) return;

    getOrder(id).then(setOrder);

    const intervalId = setInterval(() => {
      getOrder(id).then(setOrder);
    }, 2000);

    return () => clearInterval(intervalId);
  }, [id]);

  if (!order) return <p>Loading order...</p>;

  async function pay() {
    setPaying(true);

    try {
      const result = await chargeOrder(order!.id);
      setOrder(result.order);
      showToast("Payment processed successfully!", "success");
    } catch (err: any) {
      showToast(err.message || "Payment failed. Please try again.", "error");
    } finally {
      setPaying(false);
    }
  }

  return (
    <div className="page">
      <h1>Order #{order.id}</h1>

      {toast && <div className={`toast ${toast.type}`}>{toast.message}</div>}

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

      {order.status === "PENDING" && (
        <button
          className="primary"
          onClick={pay}
          disabled={paying}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            marginTop: "16px",
          }}
        >
          {paying && (
            <svg className="spinner" viewBox="0 0 24 24" fill="none">
              <circle
                cx="12"
                cy="12"
                r="10"
                stroke="rgba(255,255,255,0.2)"
                strokeWidth="4"
              ></circle>
              <path
                d="M12 2a10 10 0 0 1 10 10"
                stroke="#fff"
                strokeLinecap="round"
                strokeWidth="4"
              ></path>
            </svg>
          )}
          {paying ? "Charging..." : "Pay now"}
        </button>
      )}
    </div>
  );
}
