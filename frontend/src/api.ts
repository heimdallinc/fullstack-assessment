import type { Order, Product } from "./types";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:3000";

async function request<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || res.statusText);
  }
  return data as T;
}

// Single source of truth for the admin bearer header so it is not duplicated
// across admin calls. (See AUTH note: this still reads a static token; swap
// this helper out when a real access/refresh flow is added.)
function adminAuthHeaders(): Record<string, string> {
  const token =
    localStorage.getItem("admin_token") ??
    import.meta.env.VITE_ADMIN_TOKEN ??
    "";
  return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
}

export function listProducts(q?: string): Promise<Product[]> {
  const qs = q ? `?q=${encodeURIComponent(q)}` : "";
  return request<Product[]>(`/products${qs}`);
}

export function getProduct(id: number | string): Promise<Product> {
  return request<Product>(`/products/${id}`);
}

export function createOrder(body: {
  customerId: string;
  items: { productId: number; quantity: number }[];
}): Promise<Order> {
  return request<Order>("/orders", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function getOrder(id: number | string): Promise<Order> {
  return request<Order>(`/orders/${id}`);
}

export function chargeOrder(orderId: number): Promise<{ order: Order }> {
  return request<{ order: Order }>(`/payments/charge`, {
    method: "POST",
    body: JSON.stringify({ orderId }),
  });
}

export function listOrdersAdmin(): Promise<Order[]> {
  return request<Order[]>(`/orders`);
}

export function createProductAdmin(body: {
  sku: string;
  name: string;
  description?: string;
  price: number;
  stock: number;
}): Promise<Product> {
  return request<Product>(`/admin/products`, {
    method: "POST",
    headers: adminAuthHeaders(),
    body: JSON.stringify(body),
  });
}

export function updateProductAdmin(
  id: number,
  body: { price?: number; stock?: number; description?: string; name?: string },
): Promise<Product> {
  return request<Product>(`/admin/products/${id}`, {
    method: "PATCH",
    headers: adminAuthHeaders(),
    body: JSON.stringify(body),
  });
}