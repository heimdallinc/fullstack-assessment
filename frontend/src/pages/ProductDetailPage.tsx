import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { createOrder, getProduct, checkProductStock } from "../api";
import { useCart } from "../contexts/CartContext";
import type { Product } from "../types";

export default function ProductDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { add } = useCart();
  const [product, setProduct] = useState<Product | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [stockInfo, setStockInfo] = useState<{
    available: boolean;
    stock: number;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    getProduct(id)
      .then((p) => {
        setProduct(p);
        setStockInfo({ available: p.stock > 0, stock: p.stock });
      })
      .catch((err) => console.error(err));
  }, [id]);

  // Re-check stock when quantity changes
  useEffect(() => {
    if (!id || !product) return;

    const checkStock = async () => {
      try {
        const info = await checkProductStock(parseInt(id, 10), quantity);
        setStockInfo({ available: info.available, stock: info.stock });
        setError(null);
      } catch (err) {
        setError("Failed to check stock");
      }
    };

    // Debounce the stock check slightly to avoid excessive requests
    const timeoutId = setTimeout(checkStock, 300);
    return () => clearTimeout(timeoutId);
  }, [id, quantity, product]);

  async function buyNow() {
    if (!product || !stockInfo?.available) return;

    setLoading(true);
    try {
      const order = await createOrder({
        customerId: "customer_001",
        items: [{ productId: product.id, quantity }],
        totalAmount: parseFloat(product.price) * quantity,
      });
      navigate(`/orders/${order.id}`);
    } finally {
      setLoading(false);
    }
  }

  function handleAddToCart() {
    if (!product || !stockInfo?.available) {
      setError("Item is out of stock or requested quantity is unavailable");
      return;
    }
    add(product, quantity);
    setError(null);
  }

  if (!product) return <p>Loading...</p>;

  const isOutOfStock = !stockInfo?.available;

  return (
    <div className="page">
      <h1>{product.name}</h1>
      <p className="sku">{product.sku}</p>
      <div
        className="description"
        dangerouslySetInnerHTML={{ __html: product.description }}
      />
      <p className="price">${product.price}</p>
      <p className="stock">
        {stockInfo &&
          (isOutOfStock
            ? "Out of stock"
            : `${stockInfo.stock} in stock`)}
      </p>
      {error && <p className="error">{error}</p>}
      <div className="qty-row">
        <input
          type="number"
          min={1}
          max={stockInfo?.stock || 1}
          value={quantity}
          onChange={(e) => setQuantity(Number(e.target.value))}
        />
      </div>
      <div className="actions">
        <button
          onClick={handleAddToCart}
          disabled={isOutOfStock || loading}
        >
          {isOutOfStock ? "Out of stock" : "Add to cart"}
        </button>
        <button
          onClick={buyNow}
          className="primary"
          disabled={isOutOfStock || loading}
        >
          {loading ? "Processing..." : "Buy now"}
        </button>
      </div>
    </div>
  );
}
