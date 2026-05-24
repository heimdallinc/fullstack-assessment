// import { useNavigate } from "react-router-dom";
// import { useCart } from "../state/CartContext";
// import { createOrder } from "../api";

// export default function CartPage() {
//   const { items, total, remove, clear } = useCart();
//   const navigate = useNavigate();

//   async function checkout() {
//     if (items.length === 0) return;
    
//     const order = await createOrder({
//       customerId: "customer_001",
//       items: items.map((i) => ({
//         productId: i.productId,
//         quantity: i.quantity,
//       })),
//       totalAmount: total,
//     });
//     clear();
//     navigate(`/orders/${order.id}`);
//   }


//   return (
//     <div className="page">
//       <h1>Cart</h1>
//       <ul className="cart-list">
//         {items.length === 0 ? items.map((item, idx) => (
//           <li key={idx} className="cart-item">
//             <span>{item.name}</span>
//             <span>
//               {item.quantity} x ${item.price.toFixed(2)}
//             </span>
//             <span>${(item.price * item.quantity).toFixed(2)}</span>
//             <button onClick={() => remove(item.productId)}>Remove</button>
//           </li>
//         )) : <div className="page">
//         <h1>Cart</h1>
//         <p>Your cart is empty.</p>
//       </div>}
//       </ul>
//       <div className="cart-total">
//         <strong>Total:</strong> ${total.toFixed(2)}
//       </div>
//       <button className="primary" onClick={checkout}>
//         Checkout
//       </button>
//     </div>
//   ); 
// }


import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { createOrder } from "../api";
import { useCart } from "../state/CartContext";

export default function CartPage() {
  const { items, total, remove, clear } = useCart();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(false);

  async function checkout() {
    if (items.length === 0 || loading) return;

    setLoading(true);
      console.log({items})
    try {
      const order = await createOrder({
        customerId: "customer_001",
        items: items.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
        })),
        totalAmount: total,
      });

      clear();
      navigate(`/orders/${order.id}`);
    } catch (error) {
      console.error(error);
    } finally {
      setLoading(false);
    }
  }

  const isEmpty = items.length === 0;

  return (
    <div className="page">
      <h1>Cart</h1>

      {isEmpty ? (
        <p>Your cart is empty.</p>
      ) : (
        <>
          <ul className="cart-list">
            {items.map((item) => (
              <li key={item.productId} className="cart-item">
                <span>{item.name}</span>

                <span>
                  {item.quantity} × ${item.price.toFixed(2)}
                </span>

                <span>
                  ${(item.price * item.quantity).toFixed(2)}
                </span>

                <button
                  onClick={() => remove(item.productId)}
                  disabled={loading}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>

          <div className="cart-total">
            <strong>Total:</strong> ${total.toFixed(2)}
          </div>

          <button
            className="primary-checkout"
            onClick={checkout}
            disabled={loading}
          >
            {loading ? "Processing..." : "Checkout"}
          </button>
        </>
      )}
    </div>
  );
}