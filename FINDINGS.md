# Findings

Grouped by Backend / Frontend / Cross-cutting. Within each group, issues are
ordered roughly by impact. Items marked **[deferred]** were identified but not
fully fixed within the time box; the reasoning is recorded so the trade-off is
explicit rather than hidden.

## Backend

### Issue: Overselling stock under concurrent orders

- Where: `src/services/ordersService.js` `createOrder`; `src/repositories/productsRepository.js` `decrementStock`.
- Why: Stock was read, checked (`product.stock < quantity`), and decremented in
  three separate queries with no transaction and no row lock. `decrementStock`
  was passed the pool, not a transactional client, so check-then-act was not
  atomic. Two concurrent requests both read the same stock, both passed the
  check, and both decremented.
- Impact: Data integrity / oversell. Stock could go negative; orders accepted
  that cannot be fulfilled.
- Fix: Wrapped the flow in a single transaction (`withTransaction`), locked each
  product row with `SELECT ... FOR UPDATE` (`getProductByIdForUpdate`),
  re-checked stock inside the lock, and decremented with the transactional
  client. Duplicate productIds in the request are merged so each row is locked
  once, and rows are locked in sorted-ID order to avoid deadlocks. The order and
  its items are inserted in the same transaction.
- Trade-offs: `FOR UPDATE` serializes concurrent purchases of the same product,
  reducing throughput on hot items. Acceptable for correctness; a conditional
  `UPDATE ... WHERE stock >= qty RETURNING` could reduce lock contention later.

### Issue: Client-controlled order total

- Where: `src/services/ordersService.js` `createOrder`; `src/routes/ordersRoutes.js`.
- Why: `totalAmount` was taken from the request body and stored verbatim.
- Impact: Money. A client could under-pay by posting an arbitrary total.
- Fix: The total is computed server-side from each product's `price * quantity`,
  accumulated in integer cents to avoid float drift. The client-supplied
  `totalAmount` is removed from the API contract; the frontend no longer sends
  it.
- Trade-offs: None significant.

### Issue: Double-charge / non-atomic idempotency

- Where: `src/services/ordersService.js` `chargeOrder`.
- Why: The Redis idempotency check, order read, gateway charge, payment insert,
  and status flip were all unsynchronized. The Redis cache was written only
  after the charge, so concurrent in-flight requests with the same key all
  missed the cache and all charged. The DB helper
  `findPaymentByIdempotencyKey` existed but was unused.
- Impact: Money. The same order could be charged more than once (double click,
  retry, or concurrent requests).
- Fix: DB-backed idempotency via a partial unique index on
  `payments.idempotency_key`; a replay of a completed keyed request returns the
  existing payment. The PENDING->PAID transition runs under a `FOR UPDATE` lock
  on the order row and is re-checked inside the final transaction, so only one
  request flips the status and inserts a payment.
- Trade-offs: **[partial]** The external gateway call sits between transactions,
  so a crash after charging but before recording leaves a charge with no local
  payment row (the classic dual-write gap). Full correctness needs a CHARGING
  status claimed under lock before the gateway call plus a reconciliation job
  against the provider. The current fix prevents double-charge on all non-crash
  paths; the residual risk is documented rather than papered over.

### Issue: Duplicate webhooks re-marking orders paid

- Where: `src/services/ordersService.js` `processPaymentWebhook`; `src/db/schema.sql`.
- Why: Every delivery inserted an event and unconditionally called
  `markOrderAsPaid`. `payment_events` had no uniqueness on `provider_event_id`,
  so replays were accepted blindly.
- Impact: Duplicate processing; no replay protection.
- Fix: Added a UNIQUE constraint on `provider_event_id`. The handler inserts the
  event inside a transaction and treats a Postgres `23505` unique violation as
  an already-processed duplicate (acks without re-applying). The status flip is
  guarded by a `FOR UPDATE` read and applied only when the order is still
  PENDING.
- Trade-offs: **[deferred]** No HMAC signature verification against
  `WEBHOOK_SECRET` yet — the endpoint trusts the payload's identity. Dedup and
  idempotency were the higher-impact correctness items.

### Issue: SQL injection in product search

- Where: `src/repositories/productsRepository.js` `listProducts`.
- Why: The search branch interpolated `q` directly into the SQL string
  (`WHERE name ILIKE '%${q}%'`), unlike every other query in the file.
- Impact: Security. Arbitrary SQL via the `?q=` parameter.
- Fix: Parameterized the query (`ILIKE $1` with `%${q}%` bound as a value).
- Trade-offs: None.

### Issue: Admin endpoints unauthenticated

- Where: `src/routes/adminRoutes.js`.
- Why: `POST /admin/products` and `PATCH /admin/products/:id` performed no auth
  check. The frontend sent an `Authorization: Bearer` token that the backend
  ignored entirely.
- Impact: Security. Anyone could create products and mutate prices and stock.
- Fix: Added `requireAdmin` middleware comparing the Bearer token to
  `ADMIN_TOKEN` with `crypto.timingSafeEqual`, refusing the default `change-me`
  value, applied to all admin routes via `router.use`.
- Trade-offs: A static shared secret is minimal auth; real deployments want
  per-user auth/RBAC and an access/refresh token flow (noted as a follow-up).

### Issue: 500 error when an admin request has no body

- Where: `src/routes/adminRoutes.js`.
- Why: Destructuring `req.body` throws when the body is absent — for example a
  request without a JSON body or without the JSON content type leaves `req.body`
  as `undefined`, and `const { price } = undefined` throws a `TypeError`,
  surfacing as a 500.
- Impact: 500 instead of a clean validation error; poor API behaviour and noisy
  logs.
- Fix: Defaulted the destructure target (`const { ... } = req.body ?? {}`) in
  both admin routes, so a missing body yields a 400 validation response.
- Trade-offs: None.

### Issue: Permissive CORS

- Where: `src/app.js`.
- Why: `origin: "*"` combined with `credentials: true` is invalid for
  credentialed requests and broader than intended.
- Fix: Restricted the origin to `FRONTEND_ORIGIN` from config.
- Trade-offs: None for the single-origin frontend.

## Frontend

### Issue: Polling interval never cleaned up

- Where: `src/pages/OrderDetailPage.tsx`.
- Why: `setInterval` was started inside `useEffect` with no cleanup return.
  Under React 18 StrictMode and on navigation, intervals stacked and kept
  polling even after the order reached a terminal status.
- Impact: Memory leak, runaway network requests, wasted battery.
- Fix: Stored the interval handle and returned a cleanup that calls
  `clearInterval`; added a `cancelled` flag so a late response cannot set state
  after unmount; and stop polling once the order is no longer PENDING.
- Trade-offs: None.

### Issue: XSS via dangerouslySetInnerHTML

- Where: `src/pages/ProductDetailPage.tsx`.
- Why: `product.description` was rendered as raw HTML. Combined with the
  previously open admin endpoint, an attacker could store markup that executes
  for every visitor of the product page.
- Impact: Security. Stored XSS.
- Fix: Render the description as text (React escapes by default), removing
  `dangerouslySetInnerHTML`. Admin text inputs are additionally sanitized
  client-side (stripping angle brackets) as defence in depth.
- Trade-offs: No rich text in descriptions; if needed later, sanitize with a
  vetted library such as DOMPurify rather than trusting input.

### Issue: Search fetch race / stale results

- Where: `src/pages/ProductsPage.tsx`.
- Why: `load()` fired on every keystroke with no debounce and no cancellation,
  so out-of-order responses could overwrite newer results.
- Impact: UX; the product list could show stale data for the wrong query.
- Fix: Debounced to ~300ms inside an effect keyed on `q`, with an `active` flag
  in the cleanup to discard responses from superseded requests.
- Trade-offs: ~300ms latency on results — standard search debounce behaviour.

### Issue: Double-submit and swallowed errors on payment / checkout

- Where: `src/pages/OrderDetailPage.tsx` `pay`; `src/pages/CartPage.tsx` checkout.
- Why: The action buttons stayed enabled during the request and the calls had no
  error handling, so failures left the in-flight state stuck and let the user
  trigger duplicate charges/checkouts.
- Impact: UX; duplicate charge/checkout attempts; permanently stuck UI on error.
- Fix: Guard re-entry, disable the button while in flight, wrap the call in
  try/catch, surface errors in an `aria-live` region, and always reset state in
  `finally`.
- Trade-offs: None.

### Issue: Quantity input could not be edited normally

- Where: `src/pages/ProductDetailPage.tsx`.
- Why: A controlled numeric input clamped its value with
  `Math.max(1, Math.min(...))` on every `onChange`, so clearing the field or
  typing a multi-digit number was immediately forced back to a clamped value —
  the field appeared stuck and would not increment.
- Impact: UX; quantity selection effectively broken.
- Fix: Split the transient text (`qtyInput` string, allows empty / partial
  entry) from the committed number (`quantity`). The clamp into `[1, stock]`
  runs once on blur; the committed integer is what checkout uses.
- Trade-offs: None.

### Issue: Optimistic admin update without rollback

- Where: `src/pages/AdminPage.tsx` `save`.
- Why: Local product state was mutated before the network call and never
  reverted if the call failed.
- Impact: The UI showed failed edits as though they had persisted.
- Fix: Snapshot prior state, apply the optimistic update, replace with the
  server response on success, and roll back plus surface an error on failure.
  The pending draft is cleared on success so the Save control deactivates.
- Trade-offs: None.

### Issue: Add-product capability had no UI (added as a modal)

- Where: `src/pages/AdminPage.tsx`, `src/api.ts`.
- Why: The backend `POST /admin/products` endpoint existed and worked, but the
  frontend had no create form and `api.ts` had no `createProductAdmin` function,
  so products could not be created from the UI.
- Impact: Incomplete feature.
- Fix: Added `createProductAdmin` in `api.ts` (using a shared admin auth-header
  helper) and a "New product" action that opens an accessible modal
  (`role="dialog"`, `aria-modal`, `aria-labelledby`; focus moved to the first
  field on open; Escape and backdrop click close; closing is blocked
  mid-submit). The modal validates input client-side, guards double-submit,
  closes on success, and shows create errors inline within the dialog.
- Trade-offs: **[deferred]** The modal moves focus on open but does not fully
  trap Tab; a production version would trap focus within the dialog or use the
  native `<dialog>` element.

### Issue: Inline product editing — single-row, dirty-aware Save

- Where: `src/pages/AdminPage.tsx`.
- Why: The inline editor enabled editing on double-click but had no constraints,
  so multiple rows could be edited at once and Save was always enabled even when
  nothing had changed.
- Impact: UX correctness; confusing editing state and meaningless saves.
- Fix: Only one row is editable at a time (a single `editableRow` id). Clicking
  outside the active row locks it back to read-only while preserving its draft.
  Save is enabled only when a field has actually changed from its original value
  (a reverted field is dropped from the draft), and Save stays enabled after the
  row is locked as long as an unsaved edit exists. On success the draft is
  cleared and the row deactivates. A click on a read-only field shows a
  transient "double-click to edit" hint for 2 seconds (with timer cleanup on
  unmount to avoid set-state-after-unmount).
- Trade-offs: The locked-but-dirty row keeps the typed value visible because the
  inputs are uncontrolled (`defaultValue`); intentional, so the operator sees
  their pending edit.

### Issue: Frontend-generated sequential SKU is racy

- Where: `src/pages/AdminPage.tsx` `getSuggestedSku`.
- Why: The next SKU (`PR-001`, `PR-002`, ...) is derived on the client from the
  highest numeric suffix in the loaded products list. The loaded list is a
  snapshot, so two admins or two browser tabs can both compute the same next
  value.
- Impact: **[trade-off]** Under concurrent creation, two requests can generate
  the same SKU; the second is rejected by the DB `UNIQUE (sku)` constraint and
  surfaces as an error to the operator. No silent corruption, but a user-visible
  failure under concurrency.
- Fix: Sequential suggestion from the loaded list, with the DB UNIQUE constraint
  as the authoritative backstop so duplicate SKUs can never persist. The SKU
  field remains editable, so the operator can override the suggestion.
- Trade-offs: This is deliberately the simpler option and is documented as
  weaker than the backend concurrency posture. A robust version would assign the
  SKU server-side from a Postgres sequence or generated column, or keep it fully
  operator-entered with server-side uniqueness validation returning a clean 409.
  Recommended as the production follow-up.

### Issue: Unstable React list keys

- Where: ProductsPage, CartPage, OrderDetailPage, AdminPage.
- Why: Lists used `key={idx}` (array index), which causes incorrect
  reconciliation on reorder/removal.
- Fix: Use stable entity IDs (`p.id`, `item.productId`, `item.id`, `o.id`).
- Trade-offs: None.

### Issue: Admin token in localStorage / accessibility gaps **[deferred]**

- Where: `src/api.ts`, admin and storefront pages.
- Why: The admin token in `localStorage` is readable by any XSS; several inputs
  lacked labels and errors were only logged to the console.
- Fix: Added labels and `aria-live` error regions across the touched pages.
  Documented that the token should move to in-memory storage or an HttpOnly
  cookie session as part of a real auth flow.
- Trade-offs: A full session/cookie plus access/refresh redesign was out of
  scope for the time box.

## Cross-cutting

### Issue: Money handled as floating point

- Where: `CartContext` total, `ProductDetailPage` total, server total.
- Why: `parseFloat` and `price * quantity` accumulate floating-point error.
- Impact: Money; cents-level drift and mismatched client/server totals.
- Fix: The authoritative total is computed server-side in integer cents. The
  cart total is now explicitly display-only and not trusted for pricing.
- Trade-offs: Full rigor would store and transport prices as integer minor units
  end to end; the server-authoritative total removes the correctness risk
  without a schema change.

### Issue: Consistent JSON request content type

- Where: `src/api.ts`.
- Why: API calls needed a guaranteed `Content-Type: application/json` so the
  Express `express.json()` parser populates `req.body`. A missing/incorrect
  content type leaves `req.body` unparsed and was a contributor to the admin 500
  above.
- Fix: The shared `request()` helper sets `"Content-Type": "application/json"`
  on every call, so all requests are parsed consistently on the backend.
- Trade-offs: None.