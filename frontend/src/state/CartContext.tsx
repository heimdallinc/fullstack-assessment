import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  ReactNode,
} from "react";
import type { CartItem, Product } from "../types";

interface CartContextValue {
  items: CartItem[];
  add: (product: Product, quantity?: number) => void;
  remove: (productId: number) => void;
  clear: () => void;
  total: number;
}

const CartContext = createContext<CartContextValue | undefined>(undefined);

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);

  const add = useCallback((product: Product, quantity = 1) => {
    const requestedQuantity = Math.trunc(quantity);
    if (product.stock <= 0 || requestedQuantity <= 0) return;

    setItems((current) => {
      const existing = current.find((i) => i.productId === product.id);
      if (existing) {
        // Cap cart quantity to visible stock for UX; backend still owns final stock enforcement.
        const nextQuantity = Math.min(
          existing.quantity + requestedQuantity,
          product.stock,
        );
        return current.map((i) =>
          i.productId === product.id ? { ...i, quantity: nextQuantity } : i,
        );
      }
      return [
        ...current,
        {
          productId: product.id,
          name: product.name,
          price: parseFloat(product.price),
          quantity: Math.min(requestedQuantity, product.stock),
        },
      ];
    });
  }, []);

  const remove = useCallback((productId: number) => {
    setItems((current) => current.filter((i) => i.productId !== productId));
  }, []);

  const clear = useCallback(() => setItems([]), []);

  const total = useMemo(
    () => items.reduce((sum, i) => sum + i.price * i.quantity, 0),
    [items],
  );

  const value = useMemo(
    () => ({ items, add, remove, clear, total }),
    [items, add, remove, clear, total],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used inside CartProvider");
  return ctx;
}
