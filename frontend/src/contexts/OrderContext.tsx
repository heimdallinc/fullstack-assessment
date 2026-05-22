import {
  createContext,
  useContext,
  useEffect,
  useState,
  useMemo,
  useCallback,
  ReactNode,
} from "react";
import { io as createSocket } from "socket.io-client";
import { chargeOrder, getOrder } from "../api";
import type { Order } from "../types";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:3000";

interface OrderContextValue {
  order: Order | null;
  loading: boolean;
  error: string | null;
  isPending: boolean;
  fetchOrder: (orderId: number | string) => Promise<void>;
  handleCharge: (idempotencyKey: string) => Promise<void>;
}

const OrderContext = createContext<OrderContextValue | undefined>(undefined);

interface OrderProviderProps {
  children: ReactNode;
}

export function OrderProvider({ children }: OrderProviderProps) {
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [socket, setSocket] = useState<ReturnType<typeof createSocket> | null>(
    null,
  );

  // Initialize Socket.io once
  useEffect(() => {
    const newSocket = createSocket(API_URL, {
      transports: ["websocket", "polling"],
      autoConnect: true,
    });

    setSocket(newSocket);

    return () => {
      newSocket.disconnect();
    };
  }, []);

  // Listen for real-time updates if socket is connected
  useEffect(() => {
    if (!socket) return;

    const handleOrderUpdate = (payload: { orderId: number; order: Order }) => {
      console.log("[Socket] Received order update:", payload);

      // Update the order if it matches the current order
      setOrder((prevOrder) => {
        if (prevOrder && payload.orderId === prevOrder.id) {
          console.log(`[Socket] Updating order ${payload.orderId} in state`);
          return payload.order;
        }
        console.log(
          `[Socket] Skipping update for order ${payload.orderId}, not currently viewing`,
        );
        return prevOrder;
      });
    };

    socket.on("order:status-updated", handleOrderUpdate);

    return () => {
      socket.off("order:status-updated", handleOrderUpdate);
    };
  }, [socket]); // Only depend on socket to avoid re-subscription

  const fetchOrder = useCallback(async (orderId: number | string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await getOrder(orderId);
      setOrder(data);
    } catch (err) {
      setError("Failed to load order details.");
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, []);

  const handleCharge = useCallback(
    async (idempotencyKey: string) => {
      if (!order) return;

      setLoading(true);
      setError(null);
      try {
        const result = await chargeOrder(order.id, idempotencyKey);
        setOrder(result.order);
      } catch (err) {
        setError("Payment failed. Please try again.");
        console.error(err);
      } finally {
        setLoading(false);
      }
    },
    [order],
  );

  const isPending = order?.status === "PENDING";

  const value = useMemo(
    () => ({
      order,
      loading,
      error,
      isPending,
      fetchOrder,
      handleCharge,
    }),
    [order, loading, error, isPending, fetchOrder, handleCharge],
  );

  return (
    <OrderContext.Provider value={value}>{children}</OrderContext.Provider>
  );
}

export function useOrder() {
  const context = useContext(OrderContext);
  if (!context) {
    throw new Error("useOrder must be used within an OrderProvider");
  }
  return context;
}
