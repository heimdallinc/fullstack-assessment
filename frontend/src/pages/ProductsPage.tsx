// import { useEffect, useState } from "react";
// import { Link } from "react-router-dom";
// import { listProducts } from "../api";
// import type { Product } from "../types";

// export default function ProductsPage() {
//   const [products, setProducts] = useState<Product[]>([]);
//   const [q, setQ] = useState("");
//   const [loading, setLoading] = useState(false);

//   async function load() {
//     setLoading(true);
//     try {
//       const data = await listProducts(q);
//       setProducts(data);
//     } catch (err) {
//       console.error(err);
//     }
//     setLoading(false);
//   }

//   useEffect(() => {
//     load();
//   }, []);

//   return (
//     <div className="page">
//       <h1>Products</h1>
//       <div className="toolbar">
//         <input
//           type="text"
//           value={q}
//           placeholder="Search products"
//           onChange={(e) => {
//             setQ(e.target.value);
//             load();
//           }}
//         />
//       </div>
//       {loading && <p>Loading...</p>}
//       <ul className="product-grid">
//         {products.map((p, idx) => (
//           <li key={idx} className="product-card">
//             <Link to={`/products/${p.id}`}>
//               <h3>{p.name}</h3>
//               <p className="sku">{p.sku}</p>
//               <p className="price">${p.price}</p>
//               <p className="stock">
//                 {p.stock > 0 ? `${p.stock} in stock` : "Out of stock"}
//               </p>
//             </Link>
//           </li>
//         ))}
//       </ul>
//     </div>
//   );
// }


import { useEffect, useState, useRef } from "react";
import { Link } from "react-router-dom";
import { listProducts } from "../api";
import type { Product } from "../types";

export default function ProductsPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  async function load(search: string) {
    // cancel previous request (fix race condition)
    if (abortRef.current) {
      abortRef.current.abort();
    }

    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);

    try {
      const data = await listProducts(search);

      setProducts(data);
    } catch (err: any) {
      // ignore abort errors
      if (err?.name !== "AbortError") {
        console.error(err);
      }
    } finally {
      setLoading(false);
    }
  }

  // initial load
  // useEffect(() => {
  //   load("");
  // }, []);

  // // debounce search effect (fixes spam requests + stale results)
  // useEffect(() => {
  //   const timeout = setTimeout(() => {
  //     load(query);
  //   }, 300);

  //   return () => clearTimeout(timeout);
  // }, [query]);

  useEffect(() => {
    const timeout = setTimeout(() => {
      load(query);
    }, query ? 300 : 0);
  
    return () => clearTimeout(timeout);
  }, [query]);


  return (
    <div className="page">
      <h1>Products</h1>

      <div className="toolbar">
        <input
          type="text"
          value={query}
          placeholder="Search products"
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {loading && <p>Loading...</p>}

      <ul className="product-grid">
        {products?.length ? products.map((p) => (
          <li key={p.id} className="product-card">
            <Link to={`/products/${p.id}`}>
              <h3>{p.name}</h3>
              <p className="sku">{p.sku}</p>
              <p className="price">${p.price}</p>
              <p className="stock">
                {p.stock > 0 ? `${p.stock} in stock` : "Out of stock"}
              </p>
            </Link>
          </li>
        )) :  <p>Product not found.</p>}
      </ul>
    </div>
  );
}