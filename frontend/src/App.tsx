// import { Routes, Route, Link } from "react-router-dom";
// import ProductsPage from "./pages/ProductsPage";
// import ProductDetailPage from "./pages/ProductDetailPage";
// import CartPage from "./pages/CartPage";
// import OrderDetailPage from "./pages/OrderDetailPage";
// import AdminPage from "./pages/AdminPage";
// import { useCart } from "./state/CartContext";

// export default function App() {
//   const { items } = useCart();
//   const cartCount = items.reduce((s, i) => s + i.quantity, 0);

//   return (
//     <div className="app">
//       <header className="topbar">
//         <Link to="/" className="brand">
//           Storefront
//         </Link>
//         <nav>
//           <Link to="/cart">Cart ({cartCount})</Link>
//           <Link to="/admin">Admin</Link>
//         </nav>
//       </header>
//       <main className="content">
//         <Routes>
//           <Route path="/" element={<ProductsPage />} />
//           <Route path="/products/:id" element={<ProductDetailPage />} />
//           <Route path="/cart" element={<CartPage />} />
//           <Route path="/orders/:id" element={<OrderDetailPage />} />
//           <Route path="/admin" element={<AdminPage />} />
//         </Routes>
//       </main>
//     </div>
//   );
// }


import { lazy, Suspense, useMemo } from "react";
import { Routes, Route, Link } from "react-router-dom";
import { useCart } from "./state/CartContext";

 
const ProductsPage = lazy(() => import("./pages/ProductsPage"));
const ProductDetailPage = lazy(
  () => import("./pages/ProductDetailPage"),
);
const CartPage = lazy(() => import("./pages/CartPage"));
const OrderDetailPage = lazy(
  () => import("./pages/OrderDetailPage"),
);
const AdminPage = lazy(() => import("./pages/AdminPage"));

 
export default function App() {
  const { items } = useCart();

  const cartCount = useMemo(
    () =>
      items.reduce(
        (sum, item) => sum + item.quantity,
        0,
      ),
    [items],
  );

  return (
    <div className="app">
      <header className="topbar">
        <Link to="/" className="brand">
          Storefront
        </Link>

        <nav>
          <Link to="/cart">
            Cart ({cartCount})
          </Link>
          <Link to="/admin">Admin</Link>
        </nav>
      </header>

      <main className="content">
        <Suspense
          fallback={
            <div className="loading">
              Loading...
            </div>
          }
        >
          <Routes>
            <Route
              path="/"
              element={<ProductsPage />}
            />
            <Route
              path="/products/:id"
              element={<ProductDetailPage />}
            />
            <Route
              path="/cart"
              element={<CartPage />}
            />
            <Route
              path="/orders/:id"
              element={<OrderDetailPage />}
            />
            <Route
              path="/admin"
              element={<AdminPage />}
            />
          </Routes>
        </Suspense>
      </main>
    </div>
  );
}