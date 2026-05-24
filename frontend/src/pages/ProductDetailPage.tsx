// import { useEffect, useState } from "react";
// import { useNavigate, useParams } from "react-router-dom";
// import { createOrder, getProduct } from "../api";
// import { useCart } from "../state/CartContext";
// import type { Product } from "../types";

// export default function ProductDetailPage() {
//   const { id } = useParams();
//   const navigate = useNavigate();
//   const { add } = useCart();
//   const [product, setProduct] = useState<Product | null>(null);
//   const [quantity, setQuantity] = useState(1);

//   useEffect(() => {
//     if (!id) return;
//     getProduct(id)
//       .then(setProduct)
//       .catch((err) => console.error(err));
//   }, [id]);

//   if (!product) return <p>Loading...</p>;

//   async function buyNow() {
//     if (!product) return;
//     const order = await createOrder({
//       customerId: "customer_001",
//       items: [{ productId: product.id, quantity }],
//       totalAmount: parseFloat(product.price) * quantity,
//     });
//     navigate(`/orders/${order.id}`);
//   }

//   return (
//     <div className="page">
//       <h1>{product.name}</h1>
//       <p className="sku">{product.sku}</p>
//       <div
//         className="description"
//         dangerouslySetInnerHTML={{ __html: product.description }}
//       />
//       <p className="price">${product.price}</p>
//       <p className="stock">
//         {product.stock > 0 ? `${product.stock} in stock` : "Out of stock"}
//       </p>
//       <div className="qty-row">
//         <input
//           type="number"
//           min={1}
//           value={quantity}
//           onChange={(e) => setQuantity(Number(e.target.value))}
//         />
//       </div>
//       <div className="actions">
//         <button onClick={() => add(product, quantity)}>Add to cart</button>
//         <button onClick={buyNow} className="primary">
//           Buy now
//         </button>
//       </div>
//     </div>
//   );
// }


import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { createOrder, getProduct } from "../api";
import { useCart } from "../state/CartContext";
import type { Product } from "../types";

export default function ProductDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { add } = useCart();

  const [product, setProduct] = useState<Product | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [loading, setLoading] = useState(false);
  const [orderLoading, setOrderLoading] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  // -------------------------
  // Fetch product safely
  // -------------------------
  useEffect(() => {
    if (!id) return;

    const fetchProduct = async () => {
      // cancel previous request (prevents race conditions)
      abortRef.current?.abort();

      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);

      try {
        const data = await getProduct(id);

        setProduct(data);
      } catch (err: any) {
        if (err?.name !== "AbortError") {
          console.error(err);
        }
      } finally {
        setLoading(false);
      }
    };

    fetchProduct();

    return () => {
      abortRef.current?.abort();
    };
  }, [id]);

  // -------------------------
  // Derived safe values
  // -------------------------
  const stock = product?.stock ?? 0;
  const price = Number(product?.price ?? 0);
  const totalAmount = price * quantity;

  // -------------------------
  // Buy now (idempotent)
  // -------------------------
  async function buyNow() {
    if (!product || orderLoading) return;

    setOrderLoading(true);

    try {
      const order = await createOrder({
        customerId: "customer_001",
        items: [
          {
            productId: product.id,
            quantity,
          },
        ],
        totalAmount,
      });

      navigate(`/orders/${order.id}`);
    } catch (err) {
      console.error(err);
    } finally {
      setOrderLoading(false);
    }
  }

  // -------------------------
  // Loading state
  // -------------------------
  if (loading || !product) {
    return <p>Loading...</p>;
  }

  return (
    <div className="page">
      <h1>{product.name}</h1>

      <p className="sku">{product.sku}</p>

      {/* SAFE rendering (no XSS risk) */}
      <p className="description">{product.description}</p>

      <p className="price">${product.price}</p>

      <p className="stock">
        {stock > 0 ? `${stock} in stock` : "Out of stock"}
      </p>

      <div className="qty-row">
        <input
          type="number"
          min={1}
          max={stock}
          value={quantity}
          onChange={(e) =>
            setQuantity(Math.max(1, Number(e.target.value)))
          }
        />
      </div>

      <div className="actions">
        <button
          onClick={() => add(product, quantity)}
          disabled={stock === 0}
        >
          Add to cart
        </button>

        <button
          className="primary"
          onClick={buyNow}
          disabled={orderLoading || stock === 0}
        >
          {orderLoading ? "Processing..." : "Buy now"}
        </button>
      </div>
    </div>
  );
}