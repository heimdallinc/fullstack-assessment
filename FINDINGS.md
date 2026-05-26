# Findings

## Backend

### Issue: SQL Injection in Product Search

- **Where:** `backend/src/repositories/productsRepository.js` – `listProducts()`, the `WHERE name ILIKE '%${q}%'` clause used string interpolation.
- **Why:** The search query parameter `q` was interpolated directly into the SQL string instead of being passed as a parameterized value.
- **Impact:** An attacker could inject arbitrary SQL via the `?q=` query string, potentially reading, modifying, or deleting any data in the database.
- **Fix:** Changed to a parameterized query: `WHERE name ILIKE $1 OR sku ILIKE $1` with `['%' + q + '%']` as the parameter.
- **Trade-offs:** None. Parameterized queries have identical performance to interpolated strings for this workload.

---

### Issue: Race Condition / Overselling on Order Creation

- **Where:** `backend/src/services/ordersService.js` – `createOrder()`.
- **Why:** The original code checked stock availability, then decremented it, in two separate unguarded operations outside a database transaction. Two concurrent requests could both pass the stock check and both proceed to decrement, selling more stock than exists.
  - `withTransaction()` existed in the file but was never called.
  - `getProductByIdForUpdate()` existed in the repository but was (a) never called and (b) was missing the `FOR UPDATE` clause.
  - `decrementStock()` had no guard against going negative.
- **Impact:** Overselling: orders created for items with zero real stock remaining. DB `CHECK (stock >= 0)` would eventually error, but only after a confusing constraint violation, not a clean business error.
- **Fix:**
  1. Added `FOR UPDATE` to `getProductByIdForUpdate()`.
  2. Added `AND stock >= $2` to the `decrementStock()` `UPDATE` statement — the atomic CAS returns `null` if another transaction won the race.
  3. Wrapped the entire check-and-decrement sequence in `withTransaction()`.
  4. Switched from `getProductById` to `getProductByIdForUpdate` inside the transaction.
- **Trade-offs:** Holding row locks slightly increases contention under extreme concurrency, but this is unavoidable for correct stock management. A more scalable approach (queue-based reservation) is out of scope.

---

### Issue: Double-Charge Race Condition

- **Where:** `backend/src/services/ordersService.js` – `chargeOrder()`.
- **Why:** The status check (`order.status !== 'PENDING'`) and the payment record creation happened outside a transaction and without a row lock. Two simultaneous charge requests for the same order could both read `PENDING`, both pass the check, and both call the payment gateway and create payment records.
  - `getOrderByIdForUpdate()` existed in the repository but was never used.
- **Impact:** A customer could be charged twice for the same order.
- **Fix:** Wrapped the entire charge flow — status check, gateway call, payment record creation, order status update — in `withTransaction()` using `getOrderByIdForUpdate()` to serialize concurrent attempts. Only the first transaction to acquire the lock proceeds; the second reads the now-`PAID` status and returns 409.
- **Trade-offs:** The payment gateway call happens inside the transaction, which holds a row lock. This is acceptable because the gateway is a fast simulated call; in production you would want to carefully consider where in the transaction the external call sits.

---

### Issue: Non-Atomic Idempotency Key (Race-to-Cache)

- **Where:** `backend/src/services/ordersService.js` – `chargeOrder()`.
- **Why:** The original code read the Redis cache, and if absent, proceeded to charge. Two requests with the same idempotency key could both miss the cache simultaneously, both charge, and then both set the cache — effectively bypassing idempotency entirely.
- **Impact:** Double charges even with a provided idempotency key.
- **Fix:** Used Redis `SET ... NX EX` (set-if-not-exists) atomically. The first caller claims the key and sets it to `IN_PROGRESS`; subsequent callers see a non-null value and get a 409. On completion, the real result overwrites `IN_PROGRESS`. On failure, the placeholder is deleted so callers can retry.
- **Trade-offs:** If the process crashes between the NX claim and deletion on failure, the key stays as `IN_PROGRESS` for 30 seconds (the TTL), during which retries are blocked. This is a safe trade-off — 30 seconds of delay beats double charges.

---

### Issue: Duplicate Webhook Processing (Double Payment Status Update)

- **Where:** `backend/src/services/ordersService.js` – `processPaymentWebhook()`, and `backend/src/repositories/paymentsRepository.js` – `createWebhookEvent()`.
- **Why:** The webhook handler unconditionally called `markOrderAsPaid()` on every `payment_succeeded` event, with no deduplication. Payment providers frequently retry webhooks. There was also no unique constraint on `payment_events.provider_event_id`.
- **Impact:** Repeated `markOrderAsPaid()` calls (idempotent in effect but wasteful), and multiple identical rows in `payment_events`.
- **Fix:**
  1. Added `ON CONFLICT (provider_event_id) DO NOTHING` to the `createWebhookEvent` INSERT. When it returns `null`, the event was already processed.
  2. Changed `markOrderAsPaid()` to `markOrderAsPaidIfPending()` — only updates orders still in `PENDING` status.
  3. Added `UNIQUE` constraint on `payment_events.provider_event_id` in the v2 migration.
- **Trade-offs:** Requires running `db:migrate:v2` in addition to `db:migrate`. Documented in setup below.

---

### Issue: Admin Routes Have No Authentication

- **Where:** `backend/src/routes/adminRoutes.js`.
- **Why:** The `ADMIN_TOKEN` config value was defined but never checked server-side. Any caller could create or modify products.
- **Impact:** Unauthenticated write access to product catalog (price manipulation, stock manipulation, name injection).
- **Fix:** Added a `requireAdminAuth` middleware that checks the `Authorization: Bearer <token>` header against `ADMIN_TOKEN` before any admin route handler executes.
- **Trade-offs:** The token is still stored in the frontend's `.env` / localStorage (see frontend section). A proper auth system (JWT, session) would be the production solution.

---

### Issue: Client-Supplied `totalAmount` Accepted Without Verification

- **Where:** `backend/src/services/ordersService.js` – `createOrder()`.
- **Why:** The `totalAmount` field from the request body was passed directly to the database. A malicious client could send any total (e.g., `0.01`).
- **Impact:** Orders created at arbitrarily low prices. Potential financial loss.
- **Fix:** The server now calculates `totalAmount` from `product.price * quantity` for each line item, summed server-side. The client-provided `totalAmount` is ignored entirely.
- **Trade-offs:** Clients that previously passed `totalAmount` will see it silently corrected. This is the right behavior — never trust client-supplied monetary values.

---

### Issue: CORS Configured with Wildcard Origin

- **Where:** `backend/src/app.js`.
- **Why:** `cors({ origin: '*', credentials: true })` — browsers refuse to send credentials with wildcard origins, so `credentials: true` was ineffective. The wildcard also allows any origin to make requests.
- **Fix:** Changed `origin` to `FRONTEND_ORIGIN` from config (defaults to `http://localhost:5173`).
- **Trade-offs:** Requires `FRONTEND_ORIGIN` to be configured correctly in production.

---

## Frontend

### Issue: XSS via `dangerouslySetInnerHTML` on Product Description

- **Where:** `frontend/src/pages/ProductDetailPage.tsx`.
- **Why:** `dangerouslySetInnerHTML={{ __html: product.description }}` rendered the product description as raw HTML. Since admins can set descriptions (and the admin route had no auth), an attacker could store a script tag.
- **Impact:** Stored XSS: malicious JavaScript executed in any visitor's browser when viewing the product page.
- **Fix:** Changed to `<p className="description">{product.description}</p>` — React escapes text content automatically. No HTML sanitization library is needed when you don't need rich text.
- **Trade-offs:** Products with HTML-formatted descriptions (e.g., `<b>bold</b>`) will now show the raw markup as text. If rich text is required, use a sanitization library (e.g., DOMPurify) and explicitly allow only safe tags.

---

### Issue: Memory Leak — `setInterval` Never Cleared in `OrderDetailPage`

- **Where:** `frontend/src/pages/OrderDetailPage.tsx`.
- **Why:** `setInterval(() => getOrder(id).then(setOrder), 2000)` was called inside `useEffect` with no cleanup function. The interval continued firing after navigation, and a new interval was added each time the component remounted. This also caused React `setState on unmounted component` warnings.
- **Impact:** Increasing number of in-flight requests over time; stale state updates on unmounted components; potential memory growth.
- **Fix:** Captured the return value of `setInterval` and returned `() => clearInterval(interval)` from `useEffect`.
- **Trade-offs:** None.

---

### Issue: No Error Handling in `pay()` — Button Stuck in Loading State

- **Where:** `frontend/src/pages/OrderDetailPage.tsx`.
- **Why:** `setPaying(true)` was set before the async call, but if `chargeOrder()` threw, `setPaying(false)` was never called (no `finally` block), leaving the button permanently in the "Charging..." state.
- **Impact:** Users see a frozen button with no feedback on payment failure.
- **Fix:** Added `try/catch/finally`: the error is captured in state and displayed to the user; `setPaying(false)` always runs.
- **Trade-offs:** None.

---

### Issue: Pay Button Not Disabled During Payment (Double-Submit)

- **Where:** `frontend/src/pages/OrderDetailPage.tsx`.
- **Why:** While `paying` was used in button text, `disabled` was not set. A user could click "Pay now" multiple times before the first request completed.
- **Impact:** Multiple concurrent charge requests to the backend (mitigated by the backend lock, but still bad UX).
- **Fix:** Added `disabled={paying}` to the Pay button.
- **Trade-offs:** None.

---

### Issue: No Error Handling or Loading State in Cart Checkout

- **Where:** `frontend/src/pages/CartPage.tsx`.
- **Why:** `checkout()` had no `try/catch`. On API failure, the error was silently swallowed and the user saw no feedback. There was also no `loading` state, so the button could be double-clicked.
- **Impact:** Silent failures; possible duplicate order submissions.
- **Fix:** Added `loading` state, disabled button during checkout, and wrapped in `try/catch/finally` to display errors.
- **Trade-offs:** None.

---

### Issue: Search Race Condition and Stale Closure in `ProductsPage`

- **Where:** `frontend/src/pages/ProductsPage.tsx`.
- **Why:** Two bugs:
  1. `onChange` called `load()` with the old `q` state (stale closure) — `setState` is async, so `q` hadn't updated yet. The search always ran one character behind.
  2. Rapid typing created multiple in-flight requests; responses could resolve out of order, leaving stale results visible.
- **Impact:** Search queries one character behind; race conditions causing incorrect results to be displayed.
- **Fix:** Changed `load()` to accept the search string as a parameter (called with the new value directly), and added an `AbortController` to cancel superseded requests before starting a new one.
- **Trade-offs:** AbortController cancellation is "best effort" — the server processes the request regardless. For heavy search traffic, server-side debouncing would help.

---

### Issue: Optimistic State Update Applied Before API Confirms in `AdminPage`

- **Where:** `frontend/src/pages/AdminPage.tsx` – `save()`.
- **Why:** `setProducts(...)` was called before `await updateProductAdmin(...)`, so the UI reflected edits immediately even if the API call failed. On failure, the UI showed incorrect (stale/wrong) data with no rollback.
- **Impact:** Admin sees optimistic changes that were never persisted; refreshing the page would revert to the old values, creating confusion.
- **Fix:** Moved `setProducts()` to after the `await` succeeds, using the server's response as the source of truth. Added `try/catch` with an `alert()` on failure.
- **Trade-offs:** The UI now has a brief delay before reflecting changes. If low latency is important, optimistic updates can be restored with a proper rollback on failure.

---

## Cross-cutting

### Issue: Admin Token Stored in Frontend `.env` / `localStorage`

- **Where:** `frontend/src/api.ts` – `updateProductAdmin()`; `frontend/.env.example`.
- **Why:** The token is loaded from `localStorage` or `VITE_ADMIN_TOKEN` env var and sent as a Bearer header. `localStorage` is readable by any JS on the page, making it XSS-vulnerable. `VITE_` env vars are bundled into the JS output, making them public.
- **Impact:** The admin token is effectively public in the frontend bundle.
- **Fix applied:** The server now actually checks the token (previously it was never validated). The frontend storage is not changed in this PR — a proper fix requires a session-based auth flow (login page, HttpOnly cookie, server-side session), which is out of scope for this assessment.
- **Trade-offs:** The combination of server-side auth check + fixed XSS vulnerability (no longer injectable scripts) significantly reduces the attack surface. The "change-me" default token in `.env.example` is a remaining risk if not changed in production.

## Setup Notes

After applying these changes, run the additional migration:

```bash
cd backend
npm run db:migrate      # original schema
npm run db:migrate:v2   # adds UNIQUE constraints for deduplication
npm run db:seed
```
