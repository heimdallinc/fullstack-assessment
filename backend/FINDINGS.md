# FINDINGS.md

## Backend

### Issue: Migration not reliably creating schema (multi-statement execution failure)

- Where:
  - `scripts/migrate.js` (original version: `await client.query(sql)`)

- Why:
  - The migration executed the entire `schema.sql` file as a single query.
  - PostgreSQL `pg` driver does not reliably support multi-statement SQL execution in one call.
  - As a result, only part of the schema may have been applied or none at all.

- Impact:
  - Missing tables such as `orders`, `payments`, `order_items`
  - Runtime errors like:
    - `relation "orders" does not exist`
  - Complete backend failure for order-related endpoints

- Fix:
  - Split SQL file into individual statements and execute sequentially in a transaction.
  - Ensures each table creation runs independently and safely.

- Trade-offs:
  - Slightly slower migration execution
  - Requires careful handling of SQL formatting (semicolons matter)

---

### Issue: Seed script contained incorrect field mapping (silent data corruption risk)

- Where:
  - `scripts/seed.js`

- Why:
  - Typos in object property references (`descriproducttion`, `productrice`)
  - Would lead to `undefined` values or runtime errors during insert

- Impact:
  - Broken or incomplete seed data
  - Inconsistent product records
  - Hard-to-debug runtime failures depending on execution path

- Fix:
  - Corrected field mapping to use proper object properties (`description`, `price`)
  - Ensured deterministic seed data insertion inside a transaction

- Trade-offs:
  - No functional trade-off
  - Requires strict review discipline for seed scripts

---

### Issue: Missing idempotency enforcement at API boundary (frontend failure symptom)

- Where:
  - `POST /payments/charge` flow (frontend → backend contract)

- Why:
  - Backend required `Idempotency-Key` header but frontend did not consistently send it
  - No fallback generation strategy on frontend

- Impact:
  - Request rejection with:
    - `Missing Idempotency-Key header`
  - Broken payment flow UX
  - Increased retry friction

- Fix:
  - Frontend generates a unique idempotency key per payment attempt (`crypto.randomUUID()`)
  - Sends it in request headers consistently

- Trade-offs:
  - Requires frontend coordination for every payment request
  - Key storage strategy (session vs per-click) affects dedup granularity

---

### Issue: Unsafe SQL query construction in product search (SQL injection risk)

- Where:
  - `repositories/productsRepository.js → listProducts`

- Why:
  - Query string interpolates user input directly:
    ```js
    WHERE name ILIKE '%${q}%' OR sku ILIKE '%${q}%'
    ```
  - No parameterization

- Impact:
  - SQL injection vulnerability
  - Potential data leakage or database manipulation

- Fix:
  - Replaced string interpolation with parameterized queries using `$1`

- Trade-offs:
  - Slightly more verbose query construction
  - Requires pattern concatenation in parameter value instead of SQL string

---

### Issue: Lack of transactional safety in order creation (race condition risk)

- Where:
  - `ordersService.createOrder`
  - `ordersRepository.createOrder`

- Why:
  - Stock validation and stock decrement are not fully atomic across all operations
  - No `SELECT ... FOR UPDATE` locking on product rows during validation

- Impact:
  - Overselling under concurrent requests
  - Race condition between stock check and stock update

- Fix:
  - Introduced transactional flow using `withTransaction`
  - Added row-level locking (`FOR UPDATE`) when reading product stock

- Trade-offs:
  - Reduced concurrency throughput under high load
  - Increased lock contention risk

---

## Frontend

### Issue: Missing required headers for payment requests

- Where:
  - Payment request handler in frontend API layer

- Why:
  - Backend enforces `Idempotency-Key` but frontend did not include it

- Impact:
  - Payment requests fail immediately
  - Broken checkout flow

- Fix:
  - Added idempotency header using `crypto.randomUUID()`

- Trade-offs:
  - Different keys per retry vs per session affects dedup behavior

---

### Issue: Potential stale UI state in order detail polling

- Where:
  - `/orders/:id` frontend view (auto-refresh logic)

- Why:
  - Repeated polling without proper request cancellation or state guarding
  - Possible race condition between responses

- Impact:
  - UI may show outdated order/payment status
  - Flickering or inconsistent state rendering

- Fix:
  - Ensure latest response wins using request versioning or abort controllers

- Trade-offs:
  - More complex state handling logic
  - Slight overhead in managing request lifecycle

---

## Cross-cutting

### Issue: Weak idempotency caching strategy (Redis dependency risk)

- Where:
  - `chargeOrder` service logic

- Why:
  - Idempotency relies on Redis key existence only
  - No fallback persistence in DB

- Impact:
  - Cache eviction leads to duplicate charges
  - Risk of inconsistent payment state in distributed systems

- Fix:
  - Introduced Redis-based idempotency key with TTL
  - Cached full response payload

- Trade-offs:
  - Redis becomes critical dependency
  - Requires careful TTL tuning

---

### Issue: Inconsistent error handling strategy across services

- Where:
  - Services + repositories

- Why:
  - Some errors use `error.status`, others throw raw `Error`
  - No unified domain error structure

- Impact:
  - Inconsistent API responses
  - Harder frontend error handling

- Fix:
  - Standardized error throwing with `status` + message pattern
  - Centralized error middleware normalization

- Trade-offs:
  - Requires refactoring across multiple modules
  - Slight boilerplate increase per service