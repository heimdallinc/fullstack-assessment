# Findings

## Backend

### Issue: SQL Injection in listProducts

- Where: `backend/src/repositories/productsRepository.js` line 9, inside the `if (q)` branch of `listProducts`.
- Why: The `q` parameter is interpolated directly into the SQL string via a template literal instead of being passed as a bound parameter.
- Impact: An attacker can inject arbitrary SQL through the product search input, enabling full table read, exfiltration, or manipulation.
- Fix: Replace the interpolated pattern with a `$1` placeholder and pass `%${q}%` as the second argument to `client.query`.
- Trade-offs: None — parameterized queries carry no performance cost and the change is fully backwards-compatible.

---

### Issue: getProductByIdForUpdate missing FOR UPDATE clause

- Where: `backend/src/repositories/productsRepository.js` lines 37–45, the `getProductByIdForUpdate` function body.
- Why: The `FOR UPDATE` clause was omitted from the SELECT query, making the function semantically identical to `getProductById`.
- Impact: Concurrent transactions can both pass the stock check before either decrement commits, defeating the row-level lock the function name promises and enabling oversell.
- Fix: Append `FOR UPDATE` to the SELECT statement so PostgreSQL holds a write-intent lock on the row for the duration of the calling transaction.
- Trade-offs: Locked rows block concurrent reads under high contention, increasing wait time on frequently ordered products.

---

### Issue: Hardcoded HTTP status codes in ordersService

- Where: `backend/src/services/ordersService.js` lines 64, 70, and 125 inside `chargeOrder` and `getOrderById`.
- Why: `error.status` is assigned the integer literals `404` and `409` despite `HTTP_STATUS` being imported at line 7 and used consistently everywhere else in the same file.
- Impact: If status codes are remapped in `http/status.js`, these two locations silently diverge and send incorrect response codes to clients.
- Fix: Replace `404` with `HTTP_STATUS.NOT_FOUND` and `409` with `HTTP_STATUS.CONFLICT` to restore consistency with the centralized constant object.
- Trade-offs: None — this is a pure consistency fix with no runtime behaviour change.

---

### Issue: markOrderAsPaid overwrites any order status

- Where: `backend/src/repositories/ordersRepository.js` lines 62–72, the `UPDATE` statement inside `markOrderAsPaid`.
- Why: The `WHERE` clause filters only by `id`, with no predicate on the current `status` column, so the update executes regardless of the order's existing state.
- Impact: A duplicate webhook or retry can overwrite a `CANCELLED` or `FAILED` order to `PAID`, corrupting the order state machine and potentially releasing funds incorrectly.
- Fix: Add `AND status = 'PENDING'` to the `WHERE` clause so the update is a no-op for any order that is not currently `PENDING`.
- Trade-offs: Callers now receive `null` for non-PENDING orders rather than the updated row, so call sites must handle a `null` return without treating it as an error.

---

### Issue: CORS wildcard origin combined with credentials

- Where: `backend/src/middlewares/cors.js` lines 3–6, the object passed to the `cors()` middleware factory.
- Why: `origin: '*'` and `credentials: true` are set together, a combination the CORS specification explicitly forbids.
- Impact: Browsers reject all credentialed cross-origin preflight responses, silently breaking cookie-based authentication and any future auth-gated requests from the frontend.
- Fix: Replace `origin: '*'` with `FRONTEND_ORIGIN` imported from `config/env.js`, which is already defined and available for this purpose.
- Trade-offs: Only the single configured origin is permitted with credentials, so each deployment environment must have `FRONTEND_ORIGIN` set correctly.

---

### Issue: chargeOrder double-charge race condition

- Where: `backend/src/services/ordersService.js` lines 53–98, the `chargeOrder` function.
- Why: `getOrderById` is called without a row lock or enclosing transaction, leaving an open window between the status check and the gateway call where a concurrent request can pass the same `PENDING` guard.
- Impact: Two simultaneous charge requests for the same order can both call the payment gateway before either marks the order `PAID`, resulting in a double charge against the customer.
- Fix: Wrap the order fetch, status check, gateway call, and payment record in a `withTransaction` callback using `getOrderByIdForUpdate` to hold a `FOR UPDATE` lock for the full duration.
- Trade-offs: The payment gateway call now runs inside an open database transaction, so a slow gateway response holds the connection and lock longer, increasing contention under load.

---

### Issue: createOrder oversell race condition

- Where: `backend/src/services/ordersService.js` lines 9–51, the `createOrder` function.
- Why: The stock read, stock decrement, and order insert are three separate auto-committed pool operations with no transaction or row lock binding them together.
- Impact: Two concurrent order requests for the same product can both pass the stock guard and both decrement stock, driving the value negative and overselling inventory.
- Fix: Wrap all three operations in a single `withTransaction` callback and replace `getProductById` with `getProductByIdForUpdate` to hold a row lock from the check through the decrement and insert.
- Trade-offs: High concurrency on a popular product serializes order creation through the lock, increasing p99 latency under heavy load.

---

### Issue: totalAmount accepted from the client

- Where: `backend/src/controllers/orders.controller.js` line 6 and `backend/src/services/ordersService.js` line 48.
- Why: `totalAmount` is extracted from `req.body` and stored verbatim, despite the server already deriving authoritative `unitPrice` values from the database for every item.
- Impact: Any client can submit an arbitrarily low `totalAmount` and be charged that amount instead of the real order total, enabling financial loss on every order.
- Fix: Remove `totalAmount` from the request and compute it in the service by reducing `enrichedItems` with `sum + item.unitPrice * item.quantity`.
- Trade-offs: Promotional discounts or coupon logic that previously piggybacked on client-supplied totals must be implemented as a dedicated server-side mechanism.

---

### Issue: Admin routes have no authentication

- Where: `backend/src/routes/admin.routes.js` lines 1–9, both `POST /products` and `PATCH /products/:id` route registrations.
- Why: No middleware validates the `Authorization` header despite `ADMIN_TOKEN` being defined in `config/env.js` and available for exactly this purpose.
- Impact: Any unauthenticated caller can create or overwrite products, enabling arbitrary catalogue manipulation and stored XSS payload injection via the description field.
- Fix: Add a `router.use` middleware that compares `req.headers.authorization` to `Bearer ${ADMIN_TOKEN}` and responds `401` on mismatch, before any route handler runs.
- Trade-offs: The token is a static shared secret with no expiry, so a leaked token requires a manual `ADMIN_TOKEN` environment variable rotation to invalidate.

---

## Frontend

### Issue: setInterval not cleared on unmount in OrderDetailPage

- Where: `frontend/src/pages/OrderDetailPage.tsx` lines 11–18, the `useEffect` that starts the polling interval.
- Why: `setInterval` is called without storing its return value or returning a cleanup function, so no interval is ever cancelled when the component unmounts or `id` changes.
- Impact: Each navigation to the order page accumulates a new polling interval that outlives the component, leaking network requests and calling `setOrder` on an unmounted component indefinitely.
- Fix: Store the `setInterval` return value in `intervalId` and return `() => clearInterval(intervalId)` from the effect so React cancels the interval on cleanup.
- Trade-offs: None — the polling behaviour is unchanged; the fix only adds the missing teardown.

---

### Issue: Product search fires with stale q value

- Where: `frontend/src/pages/ProductsPage.tsx` line 23 (`useEffect` dependency array) and lines 35–37 (`onChange` handler body).
- Why: `load()` is called in the same synchronous tick as `setQ`, but React state updates are asynchronous, so `load` closes over the previous render's `q` value.
- Impact: Every keystroke fires a search request with the value from the previous keystroke, meaning results are always one character behind the user's actual input.
- Fix: Change the `useEffect` dependency array from `[]` to `[q]` so the effect drives the fetch after each re-render, and remove the redundant `load()` call from `onChange`.
- Trade-offs: Fetches now fire on every keystroke with no debouncing, which increases API request volume; a debounce can be added as a follow-up without changing this fix.

---

## Cross-cutting

### Issue: Client-computed totalAmount trusted across the API boundary

- Where: `frontend/src/pages/CartPage.tsx` line 17 and `frontend/src/pages/ProductDetailPage.tsx` line 28 (source), consumed by `backend/src/services/ordersService.js` line 48.
- Why: Both order entry points compute a price on the frontend and send it as `totalAmount` in the request body, and the backend stores and uses that value verbatim without comparing it against the server-derived unit prices already present in `enrichedItems`.
- Impact: Any user can manipulate `totalAmount` in the request payload and be charged that value instead of the real order total, causing direct financial loss on every tampered order.
- Fix: Remove `totalAmount` from both frontend `createOrder` call sites (`CartPage.tsx` and `ProductDetailPage.tsx`) and from the `api.ts` type signature; the backend already derives the total server-side from `enrichedItems` so no backend change is required.
- Trade-offs: Any discount or promotional pricing currently passed through `totalAmount` from the client must be re-implemented as a server-side mechanism before this change can ship without breaking existing behaviour.
