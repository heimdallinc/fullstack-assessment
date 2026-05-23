# FINDINGS.md

## Summary

11 bugs found across backend and frontend covering concurrency, idempotency, authentication, SQL injection, XSS, and UX correctness. All are fixed. Where not fully fixed, the trade-off is noted.

---

## Backend

### BUG-1 — Oversell Race Condition in `createOrder` (CRITICAL)

**What:** `createOrder` read stock outside a transaction, then decremented stock in a separate call. Two concurrent requests could both read `stock = 1`, both pass the check, and both decrement — driving stock to `-1`.

**Root cause:** No transaction wrapping the check + decrement + insert. `withTransaction` existed but was never used. `decrementStock` had no `WHERE stock >= $2` guard at DB level.

**Fix:**
- Wrapped the entire read-check-decrement-insert in `withTransaction`
- Used `getProductByIdForUpdate` (acquires `SELECT ... FOR UPDATE` row-level lock) — concurrent transactions block until the first commits
- Added `WHERE id = $1 AND stock >= $2` to `decrementStock` so the UPDATE is a no-op if another transaction won the race; the service checks for null return and throws 409

**Trade-offs:** `FOR UPDATE` serializes concurrent orders for the same product. This is correct behaviour and acceptable for a storefront. At very high throughput, a queue-based approach would scale better, but that's out of scope here.

---

### BUG-2 — Double-Charge in `chargeOrder` (CRITICAL)

**What:** Two concurrent charge requests for the same order could both pass the `status !== 'PENDING'` check (reading the same uncommitted row state), both call the payment gateway, and both create payment records — double-charging the customer.

**Root cause:** No row-level lock on the order before status check. `getOrderByIdForUpdate` existed but was never used.

**Fix:**
- Wrapped charge flow in `withTransaction` with `getOrderByIdForUpdate` (acquires `FOR UPDATE` lock)
- The second concurrent request blocks until the first commits, then sees `status = 'PAID'` and returns 409
- Added DB-level idempotency check (`findPaymentByIdempotencyKey`) as a durable fallback — Redis can be evicted/restarted but the DB record persists
- Added `WHERE status = 'PENDING'` to `markOrderAsPaid` as an additional DB-level guard

**Trade-offs:** The payment gateway call happens inside the transaction scope in the current fix. This holds a DB connection open during a network call (~50–600ms per env config). In production, the correct pattern is a saga or outbox: mark order as CHARGING, release the lock, call gateway, then update. Noted in code comments.

---

### BUG-3 — Webhook Not Idempotent (HIGH)

**What:** `processPaymentWebhook` had no deduplication. Duplicate webhook deliveries (normal in any payment provider) would: (a) insert multiple `payment_events` rows with the same `providerEventId`, and (b) call `markOrderAsPaid` multiple times.

**Root cause:** No `UNIQUE` constraint on `payment_events.provider_event_id`. No deduplication check before processing.

**Fix:**
- Added migration `001_webhook_event_unique.sql`: `ALTER TABLE payment_events ADD CONSTRAINT ... UNIQUE (provider_event_id)`
- Changed `createWebhookEvent` to use `ON CONFLICT (provider_event_id) DO NOTHING`
- Service checks if insert returned null (duplicate) and skips further processing
- `markOrderAsPaid` uses `WHERE status = 'PENDING'` so even if a duplicate reaches it, it's a no-op

---

### BUG-4 — SQL Injection in Product Search (CRITICAL)

**What:** The `?q=` search parameter was interpolated directly into SQL:
```js
WHERE name ILIKE '%${q}%'
```
An attacker could pass `' OR 1=1--` or destructive payloads.

**Fix:** Changed to parameterized query:
```js
WHERE name ILIKE '%' || $1 || '%'
```

---

### BUG-5 — No Authentication on Admin Routes (CRITICAL)

**What:** `POST /admin/products` and `PATCH /admin/products/:id` had zero authentication. The frontend sent a Bearer token but the backend never checked it — any HTTP client could create or modify products without credentials.

**Fix:** Added `requireAdmin` middleware that validates `Authorization: Bearer <token>` against `ADMIN_TOKEN` from environment config. Applied as `router.use(requireAdmin)` before all admin routes. Fails closed (503) if `ADMIN_TOKEN` is not configured.

---

### BUG-6 — Client-Supplied `totalAmount` Trusted (HIGH)

**What:** `createOrder` stored the `totalAmount` sent by the client directly. A user could manipulate the value to pay $1 for a $100 order.

**Fix:** Computed `totalAmount` server-side as `sum(unitPrice × quantity)` from actual product prices fetched inside the transaction. Rounded to 2 decimal places using integer arithmetic (`Math.round(x * 100) / 100`) to avoid float drift. Client-supplied value is accepted for API compatibility but ignored.

---

### BUG-7 — Wildcard CORS with `credentials: true` (MEDIUM)

**What:** `origin: "*"` with `credentials: true` is rejected by browsers (CORS spec forbids this combination) and is a security misconfiguration regardless.

**Fix:** Changed to `origin: FRONTEND_ORIGIN` from env config (defaults to `http://localhost:5173`).

---

## Frontend

### BUG-8 — Stored XSS in `ProductDetailPage` (CRITICAL)

**What:**
```tsx
<div dangerouslySetInnerHTML={{ __html: product.description }} />
```
Product description was rendered as raw HTML. Since admin routes had no auth (BUG-5), an attacker could set a description containing `<script>` tags or event handler attributes, executing arbitrary JS in every user's browser.

**Fix:** Sanitised with DOMPurify before rendering. DOMPurify strips executable content (script tags, event handlers, javascript: URIs) while preserving safe formatting HTML.

---

### BUG-9 — `setInterval` Leak in `OrderDetailPage` (HIGH)

**What:**
```tsx
setInterval(() => { getOrder(id).then(setOrder); }, 2000);
// No clearInterval, no cleanup return
```
The interval was never cleared. After navigation away from the page, the interval continued firing every 2 seconds, calling `setOrder` on an unmounted component indefinitely.

**Fix:** Stored interval ref with `useRef`, returned cleanup function from `useEffect` that calls `clearInterval`. Also added early termination: polling stops when order status is no longer `PENDING`.

---

### BUG-10 — No Loading State / Error Handling / Double-Submit Prevention (MEDIUM)

**Affected:** `CartPage.checkout()`, `OrderDetailPage.pay()`, `ProductDetailPage.buyNow()`

**What (CartPage):**
- No `loading` state — user could click Checkout multiple times, creating duplicate orders
- No `try/catch` — errors were silently swallowed
- `clear()` was called before `navigate()` — if the order creation failed, the user's cart was wiped with no order created

**What (OrderDetailPage):**
- `paying` state changed text to "Charging..." but button was not `disabled`
- No `try/catch` around `chargeOrder` — if gateway declined, `paying` was stuck `true` forever

**Fix:** Added `disabled={loading}` / `disabled={paying}` to all action buttons. Added `try/catch/finally` to reset loading state and surface error messages. Moved `clear()` to after successful order creation in CartPage.

---

### BUG-11 — Optimistic Update Before API Confirms in `AdminPage` (MEDIUM)

**What:**
```tsx
setProducts(/* update UI */);    // happens first
await updateProductAdmin(...);   // if this fails, UI shows wrong data
```
If the PATCH request failed, the UI showed the draft value as confirmed, with no error shown.

**Fix:** Awaited the API call first, then updated UI state with the server's returned `Product` object. API failure surfaces an inline error message and does not mutate displayed state.

---

## Not Fixed (noted trade-offs)

| Issue | Reason not fixed |
|---|---|
| Floating-point cart total | `parseFloat(product.price) * quantity` can produce imprecise values (e.g. $0.30000000000000004). At scale this should use integer cents. Left as-is to avoid a larger refactor — the DB uses `NUMERIC(12,2)` which is correct. |
| `customerId` hardcoded as `"customer_001"` | No auth system exists in scope. A real system would derive this from a session/JWT. |
| Payment gateway crash between charge and DB write | Requires an outbox/saga pattern. Noted in code comments. Out of scope for 8h assessment. |
| `ADMIN_TOKEN` defaults to `"change-me"` | Production deployment must set `ADMIN_TOKEN` in env. A stricter fix would refuse to start if the default is used in a non-dev environment. |
