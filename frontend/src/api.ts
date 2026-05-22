import type { Order, Product } from "./types";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:3000";

// Define an Extended options interface that allows `body` to accept raw objects/arrays
interface CustomRequestInit extends Omit<RequestInit, "body"> {
  body?: any; 
}

async function request<T>(path: string, init: CustomRequestInit = {}): Promise<T> {
  const method = (init.method || "GET").toUpperCase();
  const hasBody = ["POST", "PUT", "PATCH"].includes(method);

  // Build headers: ensure Content-Type is set for requests with body
  const headers: HeadersInit = {
    ...(hasBody ? { "Content-Type": "application/json" } : {}),
    ...(init.headers || {}),
  };

  // Prepare body: stringify if it's an object/array and not already a string
  let finalBody: BodyInit | undefined = undefined;
  
  // Checking `!= null` safely drops null and undefined types
  if (hasBody && init.body != null) {
    if (typeof init.body === "string") {
      finalBody = init.body;
    } else if (init.body instanceof FormData || init.body instanceof Blob || init.body instanceof URLSearchParams) {
      finalBody = init.body;
    } else {
      finalBody = JSON.stringify(init.body);
    }
  }

  const config: RequestInit = {
    ...init,
    headers,
    body: finalBody, // This now safely satisfies native BodyInit | undefined
  };

  const finalUrl = `${API_URL}${path}`;
  console.log(
    "[API Request]",
    method,
    finalUrl,
    "Headers:",
    headers,
    "Body (raw):",
    init.body,
    "Body (final):",
    finalBody,
  );

  const res = await fetch(finalUrl, config);
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    console.error("[API Error]", res.status, errorData);
    throw new Error(errorData?.error || res.statusText);
  }
  return res.json() as Promise<T>;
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
  totalAmount: number;
}): Promise<Order> {
  return request<Order>("/orders", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function getOrder(id: number | string): Promise<Order> {
  return request<Order>(`/orders/${id}`);
}

export function chargeOrder(
  orderId: number,
  idempotencyKey?: string,
): Promise<{ order: Order }> {
  return request<{ order: Order }>(`/payments/charge`, {
    method: "POST",
    body: JSON.stringify({ orderId, idempotencyKey }),
  });
}

export function listOrdersAdmin(): Promise<Order[]> {
  return request<Order[]>(`/orders`);
}

export function listUserOrders(customerId: string): Promise<Order[]> {
  return request<Order[]>(
    `/orders?customerId=${encodeURIComponent(customerId)}`,
  );
}

export function updateProductAdmin(
  id: number,
  body: { price?: number; stock?: number; description?: string; name?: string },
): Promise<Product> {
  const token =
    localStorage.getItem("admin_token") ??
    import.meta.env.VITE_ADMIN_TOKEN ??
    "";
  return request<Product>(`/admin/products/${id}`, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body, // Safe to pass directly now! CustomRequestInit will intercept this type.
  });
}

export function createProductAdmin(body: {
  sku: string;
  name: string;
  description?: string;
  price: number;
  stock: number;
}): Promise<Product> {
  const token =
    localStorage.getItem("admin_token") ??
    import.meta.env.VITE_ADMIN_TOKEN ??
    "";
  return request<Product>("/admin/products", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
}

export function deleteProductAdmin(id: number): Promise<{ message: string }> {
  const token =
    localStorage.getItem("admin_token") ??
    import.meta.env.VITE_ADMIN_TOKEN ??
    "";
  return request<{ message: string }>(`/admin/products/${id}`, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
}

export function checkProductStock(
  id: number,
  quantity = 1,
): Promise<{
  available: boolean;
  stock: number;
  productId: number;
  requestedQuantity: number;
}> {
  return request(`/products/${id}/check-stock`, {
    method: "POST",
    body: JSON.stringify({ quantity }),
  });
}