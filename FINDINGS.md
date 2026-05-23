# Findings
For each issue you found, document:

- **What** the issue is
- **Where** it is (file + brief code reference)
- **Why** it happens (root cause)
- **Impact** (data corruption, race, oversell, security, UX, etc.)
- **Fix** (your approach and why it is safe)
- **Trade-offs** that remain

Group by Backend / Frontend / Cross-cutting.

## Backend

### Issue: Order creation could oversell stock and trust client totals

- Where: `backend/src/services/ordersService.js` (`createOrder`) and `backend/src/repositories/productsRepository.js` (`getProductByIdForUpdate`)
- Why: Order creation read product stock outside a transaction, then decremented stock later. Concurrent requests could both observe the same available stock before either decrement committed. The backend also accepted `totalAmount` from the client instead of deriving it from authoritative product prices.
- Impact: Concurrent checkouts could oversell inventory or corrupt stock counts. A malicious client could submit a lower `totalAmount` and create underpriced orders.
- Fix: Wrapped order creation in a database transaction, locked product rows with `SELECT ... FOR UPDATE`, sorted product locks by product id to reduce deadlock risk, validated positive integer product ids/quantities, aggregated duplicate product ids, decremented stock using the transaction client, and computed `totalAmount` on the server from locked product prices.
- Trade-offs: Monetary arithmetic is still represented as JavaScript numbers at the service boundary before being stored as `NUMERIC(12, 2)`. A more robust production approach would use integer cents or a decimal library throughout application code.

### Issue: Payment charging could double-charge pending orders

- Where: `backend/src/services/ordersService.js` (`chargeOrder`), `backend/src/repositories/ordersRepository.js` (`getOrderByIdForUpdate`), and `backend/src/db/schema.sql` (`payments` idempotency index)
- Why: The charge flow read an order, checked `PENDING`, called the gateway, inserted a payment, and marked the order paid without locking the order row. Concurrent requests could both see `PENDING` and both charge. Idempotency used Redis cache only, so simultaneous requests with the same key could both miss cache before either stored a result.
- Impact: Customers could be charged more than once for the same order. Retry behavior was unsafe because idempotency was not durable and was race-prone.
- Fix: Charge now locks the order row with `SELECT ... FOR UPDATE` during the status check and payment/status write. Only one request can transition a pending order to paid; later requests see the non-pending status and fail before calling the gateway. Idempotency now checks existing payment rows, uses a short-lived Redis in-progress lock for same-key races, caches successful responses, and the schema adds a partial unique index on non-null `payments.idempotency_key`.
- Trade-offs: The current implementation calls the fake gateway while holding the DB row lock. This is simple and safe for the assessment, but in production I would prefer a `PAYMENT_PROCESSING` state or payment-attempt table so external network calls do not hold database locks.

### Issue: Payment webhooks were unauthenticated and not deduplicated

- Where: `backend/src/routes/paymentsRoutes.js` (`POST /payments/webhook`), `backend/src/services/ordersService.js` (`processPaymentWebhook`), `backend/src/repositories/paymentsRepository.js` (`createWebhookEvent`), and `backend/src/db/schema.sql` (`payment_events` index)
- Why: The webhook endpoint accepted arbitrary requests and `WEBHOOK_SECRET` was configured but unused. Provider event ids were stored without a unique constraint, so retried webhooks could be inserted and processed repeatedly.
- Impact: Any caller could forge a `payment_succeeded` event and mark an order paid. Duplicate provider retries could repeatedly execute status-update logic and create misleading event history.
- Fix: Added shared-secret verification using `X-Webhook-Secret` and constant-time comparison, inserted webhook events with `ON CONFLICT DO NOTHING`, added a unique index on `payment_events.provider_event_id`, and made duplicate events return `{ accepted: true, duplicate: true }` without reprocessing. New success events lock the order row before status updates so webhook retries cannot race with other payment flows.
- Trade-offs: This uses a simple shared secret for the fake provider. A production gateway should verify signed payloads over the raw request body, timestamp tolerance, and provider-specific event/payment identifiers.

### Issue: Admin endpoints and order listing were publicly accessible

- Where: `backend/src/routes/adminRoutes.js` (`POST/PATCH /admin/products`), `backend/src/routes/ordersRoutes.js` (`GET /orders`), `backend/src/middleware/auth.js`, and `frontend/src/api.ts` (`listOrdersAdmin`, `updateProductAdmin`)
- Why: `ADMIN_TOKEN` existed in backend config and the frontend sent a bearer token for product updates, but the backend never verified it. The admin order listing endpoint was mounted on `/orders` without any authorization check.
- Impact: Any unauthenticated caller could create/update products and view all orders/customer ids. This breaks authorization boundaries and exposes admin/customer data.
- Fix: Added `requireAdmin` middleware that validates `Authorization: Bearer <ADMIN_TOKEN>` using timing-safe comparison, applied it to all admin product routes and `GET /orders`, and updated the frontend admin order listing call to send the same bearer token as product updates.
- Trade-offs: This is still a simple shared-token admin model suitable for the assessment. `VITE_ADMIN_TOKEN` remains visible in browser bundles if used, so production should replace this with real user authentication, server-side sessions or short-lived tokens, and role-based access control.

### Issue: Product search was vulnerable to SQL injection

- Where: `backend/src/repositories/productsRepository.js` (`listProducts` search branch)
- Why: The `q` search parameter was interpolated directly into an SQL string inside an `ILIKE '%${q}%'` clause.
- Impact: A crafted search string could alter the SQL query, potentially exposing unintended rows, breaking queries, or enabling broader SQL injection impact depending on database permissions.
- Fix: Replaced string interpolation with a parameterized query using `$1` and passed the wildcard search value as a query parameter. Added a repository test proving malicious search text stays out of the SQL string.
- Trade-offs: Wildcard characters in the search text (`%`, `_`) are still treated as SQL pattern wildcards. That is acceptable for broad search, but exact literal search would require escaping those characters.

## Frontend

### Issue: Product descriptions were rendered as unsanitized raw HTML

- Where: `frontend/src/pages/ProductDetailPage.tsx` (`dangerouslySetInnerHTML` for `product.description`)
- Why: Product descriptions came from backend/admin-managed content but were inserted into the DOM as HTML without sanitization.
- Impact: A malicious product description could execute JavaScript in a shopper/admin browser, enabling stored XSS, token theft from `localStorage`, UI tampering, or forged API calls.
- Fix: Added DOMPurify and sanitize product descriptions before passing them to `dangerouslySetInnerHTML`. This preserves limited rich HTML formatting while stripping dangerous markup/attributes.
- Trade-offs: Client-side sanitization is a practical improvement for this app, but production systems should also validate/sanitize content server-side and define an explicit allowlist for supported formatting.

### Issue: Order polling leaked intervals and payment could be double-submitted

- Where: `frontend/src/pages/OrderDetailPage.tsx` (`useEffect` polling and `pay` handler) and `frontend/src/api.ts` (`chargeOrder`)
- Why: The order detail page created a `setInterval` without cleanup, so navigating away or changing order ids left old pollers running. The Pay button stayed clickable while a charge was in flight and the frontend did not send an idempotency key.
- Impact: Stale pollers could update unmounted/outdated pages, waste network calls, and show inconsistent state. Double-clicking Pay could send multiple charge requests, amplifying backend double-charge risks. Errors were also not visible to users.
- Fix: Added interval cleanup and an `active` guard to avoid stale state updates, surfaced load/payment errors with `role="alert"`, disabled the Pay button while charging, guarded the handler against re-entry, and send a per-attempt `Idempotency-Key` header with charge requests.
- Trade-offs: Polling still runs every two seconds even after terminal statuses. A more polished version could stop polling on `PAID`, `FAILED`, or `CANCELLED`, or use server-sent events/websockets for real-time updates.

### Issue: Product search used stale state and could display stale results

- Where: `frontend/src/pages/ProductsPage.tsx` (`onChange`, product loading effect, product list keys)
- Why: The input handler called `setQ()` and then immediately loaded using the previous `q` state value. Multiple in-flight searches could resolve out of order and overwrite newer results. Errors were only logged and product cards used array indexes as React keys.
- Impact: Users could see search results for the wrong query, stale responses could replace current results, failures were silent, and index keys could cause incorrect list reconciliation when results changed.
- Fix: Debounced the search input, moved product loading into a `useEffect` keyed by the debounced query, added `AbortController` cancellation so stale in-flight searches are aborted, surfaced errors with `role="alert"`, and switched product cards to stable `product.id` keys.
- Trade-offs: The debounce delay is fixed at 300ms. A production UI might tune this based on analytics, add a minimum query length, or use server-side ranking/pagination for larger catalogs.

### Issue: Cart and checkout accepted invalid actions and silently failed

- Where: `frontend/src/pages/ProductDetailPage.tsx` (quantity/add/buy actions), `frontend/src/state/CartContext.tsx` (`add`), and `frontend/src/pages/CartPage.tsx` (`checkout`)
- Why: Quantity input accepted invalid or excessive values, Add/Buy stayed enabled for unavailable products, cart additions could exceed visible stock, checkout could be clicked repeatedly, and checkout errors were not shown to users.
- Impact: Users could submit invalid quantities, overfill the cart relative to displayed stock, create duplicate checkout requests, or be left without feedback when order creation failed. Backend validation protects data integrity, but the frontend UX encouraged bad requests.
- Fix: Clamped product-detail quantities to positive integers within visible stock, disabled Add/Buy for invalid or out-of-stock states, guarded Buy/Checkout against re-entry, surfaced checkout/buy errors with `role="alert"`, capped cart quantity to visible stock, and replaced cart list index keys with stable product ids.
- Trade-offs: Frontend stock is still a snapshot and can become stale before checkout. The backend remains the source of truth and may still reject checkout if another customer buys the stock first.

### Issue: Admin product edits used weak validation and optimistic updates without rollback

- Where: `backend/src/routes/adminRoutes.js` (admin product create/update validation) and `frontend/src/pages/AdminPage.tsx` (`save`, initial loading, list keys)
- Why: Admin create/update routes passed raw request values to the repository and relied mostly on database constraints for failures. The frontend updated local product state before the API call succeeded, did not roll back on failure, and did not show load/save errors.
- Impact: Invalid admin input produced inconsistent or low-quality errors, failed saves could still appear successful in the UI, duplicate clicks could submit multiple writes, and index keys could cause stale row rendering.
- Fix: Added API-boundary validation for positive prices, non-negative integer stock, and non-empty strings; added client-side validation for price/stock; changed saves to update local state only after the server accepts the write; added saving/error state; disabled the active Save button while saving; and switched admin table/list keys to stable ids.
- Trade-offs: Validation remains hand-written and basic. A production app should use a shared schema/validation library, stronger field length constraints, and a proper form state library for larger admin forms.

## Cross-cutting

### Issue: CORS remains permissive by decision

- Where: `backend/src/app.js` (`cors({ origin: "*", credentials: true })`)
- Why: The API still uses wildcard CORS while also setting `credentials: true`. This was identified during review, but the project owner asked to leave the behavior unchanged for now.
- Impact: A permissive CORS policy is not a substitute for auth and can be confusing/unsafe if credentialed browser requests are introduced. Browsers also do not treat wildcard origins and credentials as a secure production pairing.
- Fix: Not changed by request. The recommended production fix would be to read `FRONTEND_ORIGIN`, allow only known origins, and keep credentials enabled only when actually needed.
- Trade-offs: Leaving this unchanged preserves current local/dev behavior and avoids introducing environment-specific setup friction, but it should be revisited before production deployment.
