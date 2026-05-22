import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useMemo,
  ReactNode,
} from "react";
import { io as createSocket } from "socket.io-client";
import {
  listOrdersAdmin,
  listProducts,
  updateProductAdmin,
  createProductAdmin,
  deleteProductAdmin,
} from "../api";
import type { Order, Product } from "../types";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:3000";

interface AdminContextValue {
  orders: Order[];
  products: Product[];
  editing: Record<number, Partial<Product>>;
  newProduct: {
    sku: string;
    name: string;
    description: string;
    price: number;
    stock: number;
  };
  creating: boolean;
  loading: boolean;
  error: string | null;
  onChangeField: (id: number, field: keyof Product, value: string) => void;
  save: (product: Product) => Promise<void>;
  handleCreateProduct: () => Promise<void>;
  handleDeleteProduct: (id: number) => Promise<void>;
  updateNewProduct: (
    field: keyof AdminContextValue["newProduct"],
    value: string | number,
  ) => void;
  refreshData: () => Promise<void>;
}

const AdminContext = createContext<AdminContextValue | undefined>(undefined);

interface AdminProviderProps {
  children: ReactNode;
}

export function AdminProvider({ children }: AdminProviderProps) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [editing, setEditing] = useState<Record<number, Partial<Product>>>({});
  const [newProduct, setNewProduct] = useState({
    sku: "",
    name: "",
    description: "",
    price: 0,
    stock: 0,
  });
  const [creating, setCreating] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Load initial data
  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ordersData, productsData] = await Promise.all([
        listOrdersAdmin(),
        listProducts(),
      ]);
      setOrders(ordersData);
      setProducts(productsData);
    } catch (err) {
      setError("Failed to load admin data");
      console.error("[AdminContext] Failed to load data:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  // Initialize data and WebSocket connection
  useEffect(() => {
    loadData();

    // Socket.io for real-time updates
    const socket = createSocket(API_URL, {
      transports: ["websocket", "polling"],
      autoConnect: true,
    });

    socket.on("product:updated", (payload) => {
      if (payload.action === "created") {
        setProducts((current) => [...current, payload.product]);
      } else if (payload.action === "updated") {
        setProducts((current) =>
          current.map((p) =>
            p.id === payload.product.id ? payload.product : p,
          ),
        );
      } else if (payload.action === "deleted") {
        setProducts((current) =>
          current.filter((p) => p.id !== payload.productId),
        );
      }
    });

    return () => {
      socket.off("product:updated");
      socket.disconnect();
    };
  }, [loadData]);

  // Handle field changes in editing mode
  const onChangeField = useCallback(
    (id: number, field: keyof Product, value: string) => {
      setEditing((prev) => ({
        ...prev,
        [id]: { ...prev[id], [field]: value },
      }));
    },
    [],
  );

  // Save product changes
  const save = useCallback(
    async (product: Product) => {
      const draft = editing[product.id] || {};

      // Build the update payload with only the changed fields
      const updateData: {
        price?: number;
        stock?: number;
        description?: string;
        name?: string;
      } = {};

      if (
        draft.price !== undefined &&
        Number(draft.price) !== Number(product.price)
      ) {
        updateData.price = Number(draft.price);
      }
      if (draft.stock !== undefined && Number(draft.stock) !== product.stock) {
        updateData.stock = Number(draft.stock);
      }
      if (
        draft.description !== undefined &&
        draft.description !== product.description
      ) {
        updateData.description = draft.description;
      }
      if (draft.name !== undefined && draft.name !== product.name) {
        updateData.name = draft.name;
      }

      // If no fields changed, skip the update
      if (Object.keys(updateData).length === 0) {
        console.log("[AdminContext] No changes detected, skipping update");
        setEditing((prev) => {
          const newEditing = { ...prev };
          delete newEditing[product.id];
          return newEditing;
        });
        return;
      }

      console.log("[AdminContext] Sending update payload:", updateData);

      // Optimistically update the UI
      setProducts((current) =>
        current.map((it) =>
          it.id === product.id
            ? {
                ...it,
                ...updateData,
                price: String(updateData.price ?? it.price),
              }
            : it,
        ),
      );

      try {
        await updateProductAdmin(product.id, updateData);
        // Clear editing state after successful update
        setEditing((prev) => {
          const newEditing = { ...prev };
          delete newEditing[product.id];
          return newEditing;
        });
      } catch (err) {
        console.error("[AdminContext] Failed to update product:", err);
        setError("Failed to update product");
        alert("Failed to update product");
        // Reload products on error
        loadData();
      }
    },
    [editing, loadData],
  );

  // Handle product creation
  const handleCreateProduct = useCallback(async () => {
    if (!newProduct.sku || !newProduct.name) {
      setError("SKU and name are required");
      alert("SKU and name are required");
      return;
    }

    const productPayload = {
      sku: newProduct.sku,
      name: newProduct.name,
      description: newProduct.description,
      price: Number(newProduct.price),
      stock: Number(newProduct.stock),
    };
    console.log(
      "[AdminContext] Sending create product request:",
      productPayload,
    );

    setCreating(true);
    setError(null);
    try {
      await createProductAdmin(productPayload);
      // Clear form after successful creation
      setNewProduct({
        sku: "",
        name: "",
        description: "",
        price: 0,
        stock: 0,
      });
      // Refresh the product list
      await loadData();
    } catch (err) {
      console.error("[AdminContext] Failed to create product:", err);
      setError("Failed to create product");
      alert("Failed to create product");
    } finally {
      setCreating(false);
    }
  }, [newProduct, loadData]);

  // Handle product deletion
  const handleDeleteProduct = useCallback(
    async (id: number) => {
      if (!confirm("Are you sure you want to delete this product?")) {
        return;
      }

      setError(null);
      try {
        await deleteProductAdmin(id);
        // Product list will be updated via WebSocket event
      } catch (err) {
        console.error("[AdminContext] Failed to delete product:", err);
        setError("Failed to delete product");
        alert("Failed to delete product");
        // Reload products in case of error
        await loadData();
      }
    },
    [loadData],
  );

  // Handle new product form updates
  const updateNewProduct = useCallback(
    (field: keyof AdminContextValue["newProduct"], value: string | number) => {
      setNewProduct((prev) => ({
        ...prev,
        [field]: value,
      }));
    },
    [],
  );

  const value = useMemo(
    () => ({
      orders,
      products,
      editing,
      newProduct,
      creating,
      loading,
      error,
      onChangeField,
      save,
      handleCreateProduct,
      handleDeleteProduct,
      updateNewProduct,
      refreshData: loadData,
    }),
    [
      orders,
      products,
      editing,
      newProduct,
      creating,
      loading,
      error,
      onChangeField,
      save,
      handleCreateProduct,
      handleDeleteProduct,
      updateNewProduct,
      loadData,
    ],
  );

  return (
    <AdminContext.Provider value={value}>{children}</AdminContext.Provider>
  );
}

export function useAdmin() {
  const context = useContext(AdminContext);
  if (!context) {
    throw new Error("useAdmin must be used within an AdminProvider");
  }
  return context;
}
