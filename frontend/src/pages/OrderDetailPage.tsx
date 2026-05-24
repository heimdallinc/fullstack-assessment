// import { useEffect, useState } from "react";
// import { useParams } from "react-router-dom";
// import { chargeOrder, getOrder } from "../api";
// import type { Order } from "../types";

// export default function OrderDetailPage() {
//   const { id } = useParams();
//   const [order, setOrder] = useState<Order | null>(null);
//   const [paying, setPaying] = useState(false);

//   useEffect(() => {
//     if (!id) return;
//     getOrder(id).then(setOrder);

//     setInterval(() => {
//       getOrder(id).then(setOrder);
//     }, 2000);
//   }, [id]);

//   if (!order) return <p>Loading order...</p>;

//   async function pay() {
//     setPaying(true);
//     const result = await chargeOrder(order!.id);
//     setOrder(result.order);
//     setPaying(false);
//   }

//   return (
//     <div className="page">
//       <h1>Order #{order.id}</h1>
//       <p>
//         Status: <span className={`status ${order.status}`}>{order.status}</span>
//       </p>
//       <p>Total: ${order.totalAmount}</p>

//       <h2>Items</h2>
//       <ul>
//         {(order.items || []).map((item, idx) => (
//           <li key={idx}>
//             {item.name} x {item.quantity} @ ${item.unitPrice}
//           </li>
//         ))}
//       </ul>

//       <h2>Payments</h2>
//       {(order.payments || []).length === 0 && <p>No payments yet.</p>}
//       <ul>
//         {(order.payments || []).map((p, idx) => (
//           <li key={idx}>
//             {p.status} - ${p.amount} ({p.providerTxnId})
//           </li>
//         ))}
//       </ul>

//       {order.status === "PENDING" && (
//         <button className="primary" onClick={pay}>
//           {paying ? "Charging..." : "Pay now"}
//         </button>
//       )}
//     </div>
//   );
// }


import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { chargeOrder, getOrder } from "../api";
import type { Order } from "../types";

export default function OrderDetailPage() {
  const { id } = useParams();

  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState(false);

  const intervalRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  async function fetchOrder(orderId: string) {
    try {
      const data = await getOrder(orderId);
      if (!mountedRef.current) return;

      setOrder(data);
    } catch (err) {
      console.error(err);
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }

  useEffect(() => {
    if (!id) return;

    mountedRef.current = true;

    // ❗ IMPORTANT: clear any existing interval first
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }

    fetchOrder(id);

    intervalRef.current = window.setInterval(() => {
      getOrder(id)
        .then((data) => {
          if (!mountedRef.current) return;

          setOrder(data);

          // stop polling when done
          if (data.status !== "PENDING") {
            if (intervalRef.current) {
              clearInterval(intervalRef.current);
              intervalRef.current = null;
            }
          }
        })
        .catch(console.error);
    }, 2000);

    return () => {
      mountedRef.current = false;

      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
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

      // stop polling immediately
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    } catch (err) {
      console.error(err);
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
        Status:{" "}
        <span className={`status ${order.status}`}>
          {order.status}
        </span>
      </p>

      <p>Total: ${order.totalAmount}</p>

      <h2>Items</h2>
      <ul>
        {(order.items ?? []).map((item) => (
          <li key={item.productId}>
            {item.name} × {item.quantity} @ $
            {item.unitPrice}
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