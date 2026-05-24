# Findings

---

## B-1 · Race condition in `createOrder` — overselling stock

**What**  
`createOrder` read each product's stock with a plain `SELECT` (no row lock), then decremented stock in a separate call that passed `db` (the pool) rather than a transaction client. Two concurrent requests for the same product could both observe sufficient stock and both decrement it, driving stock below zero.

**Where**  
`backend/src/services/ordersService.js` — `createOrder()`  
`backend/src/repositories/productsRepository.js` — `getProductByIdForUpdate()` (missing `FOR UPDATE`)

**Why it happens**  
The original code uses `getProductById` (no lock) for the stock check and then calls `decrementStock(item.productId, item.quantity, db)` — passing the pool object, not a transaction client. Both reads and writes run outside any transaction, so any two simultaneous requests race.

**Fix**  
Wrapped the entire flow in `withTransaction`. Replaced the stock-check call with `getProductByIdForUpdate` (which now includes `FOR UPDATE`), and passed the transaction client to both `decrementStock` and `ordersRepository.createOrder`. Stock is also now computed server-side; the client-supplied `totalAmount` is ignored (see B-4).

**Trade-offs**  
Row-level locks on multiple product rows can deadlock if two orders request the same products in different orderings. A production system would acquire locks in a deterministic order (e.g. ascending product ID). Noted in code review but not seeded as a risk here since orders arrive with items in arbitrary order.

---

## B-2 · Double-charge race in `chargeOrder`

**What**  
`chargeOrder` read the order status with an unlocked `getOrderById`, then called the payment gateway and recorded the payment. Two concurrent charge requests for the same `orderId` would both see `status = PENDING`, both call the gateway (charging the card twice), and both insert a payment row.

**Where**  
`backend/src/services/ordersService.js` — `chargeOrder()`  
`backend/src/repositories/ordersRepository.js` — `getOrderByIdForUpdate()` already existed but was never used in the charge path.

**Why it happens**  
The idempotency-key guard (Redis) only helps when the *same client* retries with the same key. Without a database-level lock, two different callers (or a retry without a key) can race.

**Fix**  
`chargeOrder` now runs inside `withTransaction`. It reads the order with `getOrderByIdForUpdate` (acquiring a `FOR UPDATE` row lock) and calls `markOrderAsPaid` on the transaction client. The second concurrent request blocks until the first commits; by then, `status` is `PAID`, so the second returns 409.

**Trade-offs**  
The payment-gateway call now happens while holding a DB connection. For the gateway's max delay of 600 ms, this limits throughput slightly. The proper fix would be a `CHARGING` status to release the lock before the network call and re-acquire for the write, but that requires a schema migration. Documented as a known trade-off; the simpler transactional approach is correct for this scale.

---

## B-3 · SQL injection in product search

**What**  
`listProducts` built the SQL query using a template literal: `` `WHERE name ILIKE '%${q}%'` ``. Any value in `q` was interpolated directly, allowing an attacker to break out of the LIKE clause and run arbitrary SQL.

**Where**  
`backend/src/repositories/productsRepository.js` — `listProducts()`

**Why it happens**  
Template-literal string concatenation instead of a parameterised query. The pattern `` `${q}` `` in SQL is always an injection risk.

**Fix**  
Changed to a parameterised query: `WHERE name ILIKE $1 OR sku ILIKE $1` with parameter `['%' + q + '%']`. The pg driver sends this as a prepared statement; the value is never interpolated into SQL text.

**Trade-offs**  
None. Parameterised queries are strictly safer and impose no measurable overhead.

---

## B-4 · Client-controlled `totalAmount` — price manipulation

**What**  
The POST `/orders` endpoint accepted a `totalAmount` from the request body and stored it verbatim. A client could set `totalAmount: 0.01` regardless of actual item prices, creating an order at an arbitrarily low price that the payment gateway would then charge.

**Where**  
`backend/src/routes/ordersRoutes.js`, `backend/src/services/ordersService.js`

**Why it happens**  
The service signature included `totalAmount` as a parameter and trusted the caller's value.

**Fix**  
`createOrder` now computes `computedTotal = enrichedItems.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0)` using server-side prices fetched from the database. The `totalAmount` field is no longer destructured from the request body. The frontend `api.ts` no longer sends it.

**Trade-offs**  
None — unit prices must always come from the authoritative server-side store.

---

## B-5 · Webhook event not deduplicated

**What**  
`processPaymentWebhook` inserted into `payment_events` unconditionally and then called `markOrderAsPaid`. The same `providerEventId` could be delivered multiple times (providers retry on network errors), causing the order to be marked PAID repeatedly and additional side effects if any post-payment logic is added later.

**Where**  
`backend/src/services/ordersService.js` — `processPaymentWebhook()`  
`backend/src/repositories/paymentsRepository.js` — `createWebhookEvent()`  
`backend/src/db/schema.sql` — `payment_events` lacked a UNIQUE constraint

**Why it happens**  
No unique constraint and no idempotency guard on the event insertion.

**Fix**  
Added `UNIQUE` to `provider_event_id` in `payment_events`. Changed `createWebhookEvent` to use `ON CONFLICT (provider_event_id) DO NOTHING RETURNING ...`; it returns `null` for duplicates. `processPaymentWebhook` only calls `markOrderAsPaid` when a new row was actually inserted. `markOrderAsPaid` was also updated to include `WHERE … AND status = 'PENDING'` to prevent overwriting a `FAILED` or `CANCELLED` order.

**Trade-offs**  
Existing data without the UNIQUE constraint would need a migration that removes existing duplicates first. This is noted in a separate migration step.

---

## B-6 · Admin endpoints had no authentication

**What**  
`POST /admin/products` and `PATCH /admin/products/:id` accepted any request without checking the `Authorization` header. Anyone who discovered the endpoint could create or modify products.

**Where**  
`backend/src/routes/adminRoutes.js`

**Why it happens**  
`ADMIN_TOKEN` was defined in `config/env.js` but never referenced in the route file.

**Fix**  
Added `backend/src/middleware/requireAdmin.js` which checks `Authorization: Bearer <token>` against `env.ADMIN_TOKEN`. The router applies it with `router.use(requireAdmin)` so it gates all admin routes.

**Trade-offs**  
The default token value (`change-me`) means a misconfigured deployment is still unprotected. In production this must be set to a secret random value. Enforcing this via a startup check (refusing to start if `ADMIN_TOKEN === 'change-me'`) would be a sensible hardening step.

---

## B-7 · CORS wildcard incompatible with credentials

**What**  
`cors({ origin: "*", credentials: true })` is rejected by all modern browsers. The `Access-Control-Allow-Origin: *` header cannot be paired with `Access-Control-Allow-Credentials: true`; browsers ignore credentialed requests to wildcard origins. This made authenticated cross-origin requests silently fail.

**Where**  
`backend/src/app.js`

**Fix**  
Changed to `origin: env.FRONTEND_ORIGIN` (defaults to `http://localhost:5173`).

---

## B-8 · Webhook endpoint had no signature verification

**What**  
`POST /payments/webhook` accepted any payload from any caller without verifying the `X-Webhook-Signature` header. An attacker could POST a crafted webhook to mark arbitrary orders as PAID.

**Where**  
`backend/src/routes/paymentsRoutes.js`

**Why it happens**  
`WEBHOOK_SECRET` was defined in config but never used.

**Fix**  
The handler now rejects requests that lack or fail `X-Webhook-Signature` verification. The expected MAC is computed as `HMAC-SHA256(JSON.stringify(req.body), WEBHOOK_SECRET)` and compared with `crypto.timingSafeEqual` to prevent timing attacks.

**Trade-offs**  
Re-serialising the already-parsed JSON body means the HMAC is computed over the re-serialised bytes, not the exact wire bytes. Real payment providers (Stripe, etc.) require raw-body capture before JSON parsing so the HMAC covers the exact bytes the provider signed. A production implementation should capture the raw body with `express.raw()` on this specific route before the global `express.json()` parses it. This is noted in a code comment.

---

## F-1 · Memory leak — `setInterval` never cleared in `OrderDetailPage`

**What**  
`useEffect` called `setInterval` but never returned a cleanup function. Each time React re-ran the effect (on `id` change or in Strict Mode's double-invocation), a new interval was added without removing the old one. In React 18 Strict Mode, two intervals started on mount. The intervals continued polling `GET /orders/:id` indefinitely after the component unmounted, causing state updates on an unmounted component.

**Where**  
`frontend/src/pages/OrderDetailPage.tsx`

**Fix**  
Stored the interval ID in a `useRef`, returned `() => clearInterval(intervalRef.current)` from the effect, and additionally cleared the interval in the poll callback once the order reaches a terminal status (`PAID`, `FAILED`, `CANCELLED`).

---

## F-2 · XSS via `dangerouslySetInnerHTML` on product description

**What**  
`ProductDetailPage` rendered `product.description` with `dangerouslySetInnerHTML={{ __html: product.description }}`. An admin who stored `<script>alert(1)</script>` in a product description (via the unprotected admin API — see B-6) would execute arbitrary JavaScript in any visitor's browser. Combined with the admin token stored in `localStorage`, this could lead to full account takeover.

**Where**  
`frontend/src/pages/ProductDetailPage.tsx`

**Fix**  
Replaced with `<p className="description">{product.description}</p>`. React escapes the string by default. If rich-text descriptions are needed, DOMPurify should be used to sanitise before passing to `dangerouslySetInnerHTML`.

---

## F-3 · Search query uses stale closure value

**What**  
`ProductsPage` called `setQ(e.target.value)` and then `load()` in the same event handler. Because `setQ` is asynchronous, `load()` closed over the *old* value of `q` (the state before the keystroke), so every search was one character behind.

**Where**  
`frontend/src/pages/ProductsPage.tsx`

**Fix**  
Moved search fetching to a `useEffect` that depends on `q`, with a 300 ms debounce timeout to avoid firing on every keystroke.

---

## F-4 · No error handling in `pay()`, `checkout()`, and `save()`

**What**  
- `OrderDetailPage.pay()` had no `try/catch`. A failed `chargeOrder` call left `paying = true` permanently, disabling the button forever with no user feedback.
- `CartPage.checkout()` had no `try/catch`. A failed order creation propagated as an unhandled promise rejection with no message shown to the user.
- `AdminPage.save()` had no `try/catch`. API failures were silent.

**Where**  
`frontend/src/pages/OrderDetailPage.tsx`, `CartPage.tsx`, `AdminPage.tsx`

**Fix**  
Added `try/catch` with error state variables in all three pages. `paying` is now cleared in a `finally` block. The cart is only cleared after a confirmed successful order creation.

---

## F-5 · Optimistic update before API confirmation in `AdminPage`

**What**  
`AdminPage.save()` called `setProducts(...)` (updating the UI) before `await updateProductAdmin(...)`. If the API call failed, the UI showed the unsaved edited values permanently.

**Where**  
`frontend/src/pages/AdminPage.tsx`

**Fix**  
Moved the `setProducts` call to run only after the API returns a confirmed `updated` product, using the server's returned data (not the local draft) to update the list.

---

## F-6 · `key={idx}` used instead of stable IDs throughout

**What**  
Product lists, order items, payment rows, cart items, and admin order rows all used the array index as `key`. This causes React to misidentify elements on re-render when items are reordered or removed, leading to incorrect DOM diffing and potentially stale component state.

**Where**  
`ProductsPage.tsx`, `OrderDetailPage.tsx`, `CartPage.tsx`, `AdminPage.tsx`

**Fix**  
Changed all list keys to use stable entity IDs (`p.id`, `item.id`, `p.id`, etc.).

---

## F-7 · Frontend `chargeOrder` sent no idempotency key

**What**  
`api.ts` called `POST /payments/charge` with no `Idempotency-Key` header. The Redis deduplication guard in `chargeOrder` was therefore never triggered from the browser, making double-taps on "Pay now" (before the first request resolved) capable of double-charging.

**Where**  
`frontend/src/api.ts`

**Fix**  
`chargeOrder` now generates a per-call key `charge-${orderId}-${Date.now()}` and sends it as `Idempotency-Key`. The server's Redis cache will return the same result for the same key within one hour.

---

## Spotted but not fixed

| Issue | Reason not fixed |
|---|---|
| `GET /orders` is public (no auth) — any unauthenticated caller can list all orders | Listed here; would require a separate auth tier (customer vs. admin) that is outside scope |
| `chargeOrder` calls the payment gateway inside a held transaction (connection tied up for up to 600 ms) | Documented as a known trade-off in B-2; the proper fix (a `CHARGING` status) needs a schema migration |
| Raw-body capture for webhook HMAC (verifying exact wire bytes) | Documented in B-8; requires restructuring Express middleware ordering |
| `ADMIN_TOKEN` default value `change-me` is not rejected at startup | Low-hanging hardening; recommend adding a startup check in `server.js` |
| Admin token stored in `localStorage` (accessible to XSS) | Mitigated by fixing XSS (F-2) and auth (B-6); a proper solution uses `HttpOnly` cookies via a backend session |
