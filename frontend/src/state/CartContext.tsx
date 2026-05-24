// import {
//   createContext,
//   useCallback,
//   useContext,
//   useMemo,
//   useState,
//   ReactNode,
// } from "react";
// import type { CartItem, Product } from "../types";

// interface CartContextValue {
//   items: CartItem[];
//   add: (product: Product, quantity?: number) => void;
//   remove: (productId: number) => void;
//   clear: () => void;
//   total: number;
// }

// const CartContext = createContext<CartContextValue | undefined>(undefined);

// export function CartProvider({ children }: { children: ReactNode }) {
  
//   const [items, setItems] = useState<CartItem[]>([]);

//   const add = useCallback((product: Product, quantity = 1) => {
//     setItems((current) => {
//       const existing = current.find((i) => i.productId === product.id);
//       if (existing) {
//         return current.map((i) =>
//           i.productId === product.id
//             ? { ...i, quantity: i.quantity + quantity }
//             : i,
//         );
//       }
//       return [
//         ...current,
//         {
//           productId: product.id,
//           name: product.name,
//           price: parseFloat(product.price),
//           quantity,
//         },
//       ];
//     });
//   }, []);

//   const remove = useCallback((productId: number) => {
//     setItems((current) => current.filter((i) => i.productId !== productId));
//   }, []);

//   const clear = useCallback(() => setItems([]), []);

//   const total = useMemo(
//     () => items.reduce((sum, i) => sum + i.price * i.quantity, 0),
//     [items],
//   );

//   const value = useMemo(
//     () => ({ items, add, remove, clear, total }),
//     [items, add, remove, clear, total],
//   );

//   return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
// }

// export function useCart() {
//   const ctx = useContext(CartContext);
//   if (!ctx) throw new Error("useCart must be used inside CartProvider");
//   return ctx;
// }


import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { CartItem, Product } from "../types";

interface CartContextValue {
  items: CartItem[];
  add: (product: Product, quantity?: number) => void;
  remove: (productId: number) => void;
  clear: () => void;
  total: number;
}

const CartContext = createContext<CartContextValue | undefined>(
  undefined
);

const STORAGE_KEY = "cart";

export function CartProvider({
  children,
}: {
  children: ReactNode;
}) {
  // ----------------------------
  // Persisted cart initialization
  // ----------------------------
  const [items, setItems] = useState<CartItem[]>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });

  // ----------------------------
  // Persist cart changes
  // ----------------------------
  useEffect(() => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(items)
    );
  }, [items]);

  // ----------------------------
  // Add product safely
  // ----------------------------
  const add = useCallback(
    (product: Product, quantity = 1) => {
      const safeQty = Math.max(
        1,
        Number(quantity) || 1
      );

      const price = Number(product.price);

      if (Number.isNaN(price)) return;

      setItems((current) => {
        const existingIndex = current.findIndex(
          (item) =>
            item.productId === product.id
        );

        // already in cart
        if (existingIndex >= 0) {
          return current.map((item) =>
            item.productId === product.id
              ? {
                  ...item,
                  quantity:
                    item.quantity + safeQty,
                }
              : item
          );
        }

        // new item
        return [
          ...current,
          {
            productId: product.id,
            name: product.name,
            price,
            quantity: safeQty,
          },
        ];
      });
    },
    []
  );

  // ----------------------------
  // Remove product
  // ----------------------------
  const remove = useCallback(
    (productId: number) => {
      setItems((current) =>
        current.filter(
          (item) =>
            item.productId !== productId
        )
      );
    },
    []
  );

  // ----------------------------
  // Clear cart
  // ----------------------------
  const clear = useCallback(() => {
    setItems([]);
  }, []);

  // ----------------------------
  // Derived total
  // ----------------------------
  const total = useMemo(() => {
    return items.reduce(
      (sum, item) =>
        sum +
        item.price * item.quantity,
      0
    );
  }, [items]);

  // ----------------------------
  // Stable provider value
  // ----------------------------
  const value = useMemo(
    () => ({
      items,
      add,
      remove,
      clear,
      total,
    }),
    [items, add, remove, clear, total]
  );

  return (
    <CartContext.Provider value={value}>
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const context =
    useContext(CartContext);

  if (!context) {
    throw new Error(
      "useCart must be used inside CartProvider"
    );
  }

  return context;
}