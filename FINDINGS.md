# Findings

## Backend

### Issue: SQL Injection in listProducts

- Where: `backend/src/repositories/productsRepository.js:9`, inside the `listProducts` search branch.
- Why: `q` is interpolated directly into SQL via a template literal instead of a bound parameter.
- Impact: Full SQL injection through the search input — table read, exfiltration, or manipulation.
- Fix: Replace with a `$1` placeholder and pass `%${q}%` as the query argument.
- Trade-offs: None.

---

### Issue: getProductByIdForUpdate missing FOR UPDATE clause

- Where: `backend/src/repositories/productsRepository.js:37–45`.
- Why: `FOR UPDATE` is omitted from the SELECT, making the function identical to `getProductById`.
- Impact: Concurrent transactions both pass the stock check before either decrement commits, enabling oversell.
- Fix: Append `FOR UPDATE` to the SELECT statement.
- Trade-offs: Locked rows block concurrent reads on high-traffic products.

---

### Issue: Hardcoded HTTP status codes in ordersService

- Where: `backend/src/services/ordersService.js:64, 70, 125`.
- Why: Literals `404` and `409` are used despite `HTTP_STATUS` being imported at line 7.
- Impact: If constants are remapped in `http/status.js`, these locations silently send wrong status codes.
- Fix: Replace with `HTTP_STATUS.NOT_FOUND` and `HTTP_STATUS.CONFLICT`.
- Trade-offs: None.

---

### Issue: markOrderAsPaid overwrites any order status

- Where: `backend/src/repositories/ordersRepository.js:62–72`.
- Why: `WHERE id = $1` has no status predicate — the update runs regardless of current order state.
- Impact: A duplicate webhook or retry can overwrite a `CANCELLED` or `FAILED` order to `PAID`.
- Fix: Add `AND status = 'PENDING'` to the WHERE clause.
- Trade-offs: Call sites now receive `null` for non-PENDING orders and must handle it explicitly.

---

### Issue: CORS wildcard origin combined with credentials

- Where: `backend/src/middlewares/cors.js:3–6`.
- Why: `origin: '*'` and `credentials: true` together violate the CORS specification.
- Impact: Browsers reject all credentialed preflight responses, silently breaking cookie-based auth.
- Fix: Replace `'*'` with `FRONTEND_ORIGIN` from `config/env.js`.
- Trade-offs: Each deployment environment must have `FRONTEND_ORIGIN` set correctly.

---

### Issue: chargeOrder double-charge race condition

- Where: `backend/src/services/ordersService.js:53–98`.
- Why: `getOrderById` holds no lock; two concurrent requests both pass the `PENDING` check.
- Impact: Both requests reach the payment gateway before either writes `PAID` — double charge.
- Fix: Wrap the fetch, status check, gateway call, and payment record in `withTransaction` using `getOrderByIdForUpdate`.
- Trade-offs: Slow gateway responses hold the DB connection and lock open longer, increasing contention.

---

### Issue: createOrder oversell race condition

- Where: `backend/src/services/ordersService.js:9–51`.
- Why: Stock check and decrement are separate auto-committed pool calls with no lock between them.
- Impact: Two concurrent requests both pass the stock guard and both decrement, driving stock negative.
- Fix: Wrap check, decrement, and insert in one `withTransaction` callback using `getProductByIdForUpdate`.
- Trade-offs: Lock serializes order creation on popular products, increasing p99 latency under load.

---

### Issue: totalAmount accepted from the client

- Where: `backend/src/controllers/orders.controller.js:6`, `backend/src/services/ordersService.js:48`.
- Why: `totalAmount` from `req.body` is stored verbatim despite the server already holding authoritative unit prices.
- Impact: Any client submits an arbitrarily low amount and is charged that value.
- Fix: Remove `totalAmount` from the request; derive it in the service with `enrichedItems.reduce(...)`.
- Trade-offs: Coupon or discount logic previously piggybacking on client totals must be re-implemented server-side.

---

### Issue: Admin routes have no authentication

- Where: `backend/src/routes/admin.routes.js:1–9`.
- Why: No middleware checks the `Authorization` header despite `ADMIN_TOKEN` being defined in env.
- Impact: Any caller can create or overwrite products, enabling catalogue manipulation and stored XSS.
- Fix: Add `router.use` that validates `Bearer ${ADMIN_TOKEN}` and returns `401` on mismatch.
- Trade-offs: Static shared secret — a leak requires rotating `ADMIN_TOKEN` in the environment.

---

## Frontend

### Issue: setInterval not cleared on unmount in OrderDetailPage

- Where: `frontend/src/pages/OrderDetailPage.tsx:11–18`.
- Why: `setInterval` return value not stored; no cleanup function returned from `useEffect`.
- Impact: Intervals stack on each navigation and keep firing after the component unmounts.
- Fix: Capture `intervalId`; return `() => clearInterval(intervalId)` from the effect.
- Trade-offs: None.

---

### Issue: Product search fires with stale q value

- Where: `frontend/src/pages/ProductsPage.tsx:23, 35–37`.
- Why: `load()` is called synchronously after `setQ`; the closure captures the previous render's `q`.
- Impact: Search results are always one keystroke behind the user's actual input.
- Fix: Change `useEffect` deps to `[q]`; remove the `load()` call from `onChange`.
- Trade-offs: Fetches fire on every keystroke with no debounce — add debounce separately if needed.

---

## Cross-cutting

### Issue: Client-computed totalAmount trusted across the API boundary

- Where: `frontend/src/pages/CartPage.tsx:17`, `frontend/src/pages/ProductDetailPage.tsx:28`, consumed at `backend/src/services/ordersService.js:48`.
- Why: Both frontend entry points compute and send `totalAmount`; the backend stores it verbatim without comparing against server-derived unit prices.
- Impact: Any user manipulates the request payload to pay an arbitrary amount.
- Fix: Remove `totalAmount` from both `createOrder` call sites and from the `api.ts` type signature; backend already derives the total from `enrichedItems`.
- Trade-offs: Promotional pricing passed through client totals must be re-implemented as a server-side mechanism.
