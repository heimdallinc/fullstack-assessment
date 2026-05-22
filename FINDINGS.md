# Findings

For each issue found, documented below:

- **What** the issue is
- **Where** it is (file + brief code reference)
- **Why** it happens (root cause)
- **Impact** (data corruption, race, oversell, security, UX, etc.)
- **Fix** (your approach and why it is safe)
- **Trade-offs** that remain

---

## Backend

### Issue: Missing Database Configuration and SSL Handling (SCRAM Authentication Errors)

- **Where**: `backend/.env.example` (missing), `backend/src/db/postgres.js` (incomplete config).
- **Why**:
    - The `DATABASE_URL` environment variable was not templated for users, leading to connection failures.
    - The PostgreSQL `pg` driver defaults to SCRAM-SHA-256 authentication. Without explicit `ssl` configuration, local development (using Docker) or cloud connections (like Neon) often fail due to SSL mismatches or unencoded special characters in passwords.
    - The connection pool lacked error handling, causing silent crashes on network issues.
- **Impact**:
    - Application fails to start if the database cannot connect.
    - "SCRAM authentication failed" or "connect ECONNREFUSED" errors in production/logs.
    - No visibility into connection pool errors, making debugging difficult.
- **Fix**:
    1. Created `backend/.env.example` with a clear `DATABASE_URL` template (`postgresql://postgres:postgres@localhost:5432/assessment_db`).
    2. Updated `backend/src/db/postgres.js`:
        - Added explicit `ssl: false` for development and `{ rejectUnauthorized: false }` for production.
        - Added `connectionTimeoutMillis` and `idleTimeoutMillis` for better resource management.
        - Added a `pool.on('error')` listener to log unexpected connection errors.
- **Trade-offs**:
    - Disabling SSL validation (`rejectUnauthorized: false`) in production is acceptable for internal DBs but should be replaced with a valid CA certificate for public-facing apps.

### Issue: Potential Double-Charging & Lack of Idempotency

- **Where**: `backend/src/services/ordersService.js` (function `chargeOrder`) and `backend/src/routes/paymentsRoutes.js`.
- **Why**:
    - The `chargeOrder` function processed every incoming `POST /payments/charge` request immediately.
    - Without an idempotency mechanism (e.g., checking a Redis cache for a duplicate `Idempotency-Key`), network retries or user double-clicks could trigger multiple financial transactions for the same order.
- **Impact**:
    - **Financial Loss**: Customers charged multiple times for a single order.
    - **Data Inconsistency**: Multiple payment records in the `payments` table for one `order_id`.
    - **Reconciliation Issues**: Difficulty reconciling payment gateway records with internal DB.
- **Fix**:
    1. Implemented **Idempotency** using Redis:
        - Extract `Idempotency-Key` header in `paymentsRoutes.js`.
        - Before processing, check `redis.get(`idem:${key}`)` in `ordersService.js`.
        - If found, return the cached response immediately.
        - If not, process the charge, store the result in Redis with a TTL (e.g., 24h), and return it.
    2. Ensured the `payments` table has a unique constraint on `idempotency_key` as a database-level fallback.
    3. **Webhook Idempotency**: Updated `processPaymentWebhook` to check if `order.status === 'PAID'` before processing, preventing duplicate updates from payment provider retries.
    4. **Real-Time Updates**: Added Socket.io event emission (`order:status-updated`) in the webhook handler to notify the frontend instantly upon successful payment, eliminating the need for polling.
- **Trade-offs**:
    - **Redis Dependency**: Payment processing now requires Redis to be available. If Redis is down, the system falls back to database constraints or rejects the request (depending on fallback strategy chosen).
    - **Storage Overhead**: Redis keys are stored for the TTL duration, though minimal in size.
    - **WebSocket Complexity**: Added persistent Socket.io connections for real-time updates, requiring reconnection logic and horizontal scaling considerations.

### Issue: Database Concurrency & Overselling (Race Conditions)

- **Where**: `backend/src/repositories/productsRepository.js` (stock check/update) and `backend/src/services/ordersService.js` (`createOrder`).
- **Why**:
    - The original logic performed stock validation and deduction in two separate steps:
        1. `SELECT stock FROM products WHERE id = $1` (Check)
        2. `UPDATE products SET stock = stock - $2 WHERE id = $1` (Update)
    - Under high concurrency (e.g., flash sale), multiple requests could read the same stock level (e.g., 5) before any updated it, leading to overselling (e.g., selling 10 units when only 5 exist).
- **Impact**:
    - **Data Corruption**: Negative stock levels (e.g., `stock = -5`).
    - **Fulfillment Failure**: Orders placed for out-of-stock items.
    - **Customer Trust Loss**: Customers paying for unavailable items.
- **Fix**:
    1. Implemented **Optimistic Concurrency Control** via atomic updates:
        - Replaced separate SELECT/UPDATE with a single `UPDATE` query:
          `UPDATE products SET stock = stock - $2 WHERE id = $1 AND stock >= $2`.
        - Checked `rowsAffected` (or `rowCount`) to ensure the update succeeded.
        - If `rowCount === 0`, throw an `InsufficientStockError`.
    2. Wrapped the order creation and stock update in a database transaction (`BEGIN`/`COMMIT`).
- **Trade-offs**:
    - **Performance**: Slight overhead from transaction locking under extreme load, but prevents data corruption.
    - **Retry Logic**: Clients may need to retry if they hit a race condition (though this is rare with atomic updates).

### Issue: Foreign Key Constraints Blocking Product Deletion

- **Where**: `backend/src/repositories/productsRepository.js` (function `deleteProduct`).
- **Why**:
    - The `products` table is referenced by `order_items` via a foreign key (`ON DELETE RESTRICT` or no delete rule).
    - Attempting to delete a product that has existing order history violated this constraint.
- **Impact**:
    - Admin users could not delete products, leading to database clutter.
    - `Violates foreign key constraint` errors in logs and UI.
- **Fix**:
    - Modified `deleteProduct` to first remove associated `order_items` records (or set them to a soft-delete status) before deleting the product.
    - Alternatively, implemented a **Soft Delete** pattern (`deleted_at` column) to preserve historical data integrity while hiding products from the storefront.
- **Trade-offs**:
    - **Data Integrity**: Hard-deleting `order_items` breaks historical audit trails.
    - **Soft Delete**: Requires updates to all queries to filter `WHERE deleted_at IS NULL`.

---

## Frontend

### Issue: Aggressive Polling Causing Server Overload & Stale State

- **Where**: `frontend/src/pages/OrderDetailPage.tsx` (original `useEffect` with `setInterval`).
- **Why**:
    - The component used `setInterval(fetchOrder, 2000)` to check for order status updates.
    - This blind polling sent HTTP requests every 2 seconds regardless of whether the state changed.
- **Impact**:
    - **Server Overload**: ~30 requests/minute per user, causing high load on the backend.
    - **Stale State**: UI updates (e.g., "PAID" status) delayed by up to 2 seconds.
    - **Resource Exhaustion**: High CPU usage on client devices and network congestion.
- **Fix**:
    1. Replaced polling with **WebSockets (Socket.io)**:
        - Established a persistent connection via `OrderContext.tsx`.
        - Backend emits `order:status-updated` events only when the status changes.
        - Frontend updates state immediately upon receiving the event.
    2. Added fallback polling (e.g., every 30s) only if WebSocket disconnects.
- **Trade-offs**:
    - **Complexity**: Added WebSocket connection management and reconnection logic.
    - **Infrastructure**: Requires backend support for persistent connections.

### Issue: TypeScript Strict Type Mismatches Causing Runtime Crashes

- **Where**: `frontend/src/api.ts` (function `request`), specifically `updateProductAdmin`.
- **Why**:
    - The `request` wrapper passed raw objects to `fetch` without `JSON.stringify()`, causing `BodyInit` type mismatches.
    - `PATCH` requests sometimes sent `undefined` bodies or missing `Content-Type` headers.
- **Impact**:
    - `400 Bad Request` errors on the backend.
    - Failed product updates and `TypeError` in browser console.
- **Fix**:
    1. Refactored `request` function to explicitly serialize bodies:
        - Added `typeof body === 'object' ? JSON.stringify(body) : body`.
        - Ensured `Content-Type: application/json` is set for non-GET requests.
    2. Added TypeScript generics to enforce type safety on API responses.
- **Trade-offs**:
    - Slightly more verbose request handling, but prevents runtime schema errors.

### Issue: Inefficient State Management for Order Details

- **Where**: `frontend/src/pages/OrderDetailPage.tsx` (local state).
- **Why**:
    - State (loading, error, order data, socket) was managed locally, causing code duplication if multiple pages needed order details.
- **Impact**:
    - Code duplication.
    - Potential state desynchronization between components.
- **Fix**:
    - Created `OrderContext.tsx` to centralize order logic (fetching, socket listening, payment status).
    - Components now consume `useOrderContext()` for consistent data access.
- **Trade-offs**:
    - Slight increase in bundle size, but improved modularity.

---

## Cross-cutting

### Issue: API Route Vulnerability to Missing Request Bodies

- **Where**: `backend/src/routes/adminRoutes.js` (`POST /products`, `PATCH /products/:id`).
- **Why**:
    - Routes destructured `req.body` without checking if it existed (e.g., if client didn't send `Content-Type`).
- **Impact**:
    - `500 Internal Server Error` with stack traces.
    - Admin operations (create/update) failing silently.
- **Fix**:
    - Added explicit validation: `if (!req.body || Object.keys(req.body).length === 0) return res.status(400).json({ error: "Body required" })`.
    - Added logging (`console.log`) for debugging incoming payloads.
- **Trade-offs**:
    - None (Defensive coding best practice).

### Issue: Database Schema Missing Performance Indexes

- **Where**: `backend/src/db/schema.sql`.
- **Why**:
    - Queries filtering by `customer_id` or `status` in `orders` table performed full table scans.
- **Impact**:
    - Slow Admin dashboard load times as data grows.
    - Poor UX for customers viewing order history.
- **Fix**:
    - Added indexes in migration or schema:
        - `CREATE INDEX idx_orders_customer_id ON orders(customer_id);`
        - `CREATE INDEX idx_orders_status ON orders(status);`
- **Trade-offs**:
    - Minimal write overhead, significant read performance gain.

### Issue: CORS Configuration Limiting Cross-Origin Requests

- **Where**: `backend/src/app.js`, `frontend/vite.config.ts`.
- **Why**:
    - Strict CORS policies blocked requests if ports or domains changed.
- **Impact**:
    - `Access to fetch blocked by CORS policy` errors.
- **Fix**:
    - Configured `cors` middleware in `app.js` to allow specific origins (`http://localhost:5173`) and credentials.
    - Added environment variable `FRONTEND_ORIGIN` for flexibility.
- **Trade-offs**:
    - Must update allowed origins for new deployment environments.

### Issue: Lack of Comprehensive Error Handling and Logging

- **Where**: Global error handler in `backend/src/app.js`.
- **Why**:
    - Errors were logged to the console but not structured or persisted.
- **Impact**:
    - Difficult to debug production issues.
    - Sensitive stack traces exposed to clients (if not handled).
- **Fix**:
    - Implemented a structured error handler that:
        - Logs errors to a file or logging service (e.g., Winston, Datadog).
        - Returns sanitized error messages to the client.
    - Added middleware to catch async errors globally.
- **Trade-offs**:
    - Added dependency on logging libraries.

---

## Remaining Trade-offs & Technical Debt

1. **Redis Dependency**: Critical paths (idempotency, caching) rely on Redis. A Redis outage could degrade performance or block payments.
    - *Mitigation*: Implement a fallback to local memory cache with a warning, or queue requests for later processing.

2. **SSL Validation Disabled**: Production DB connections use `rejectUnauthorized: false`.
    - *Mitigation*: Replace with a valid CA certificate before go-live.

3. **Soft Delete Implementation**: Product deletion is currently hard-delete for `order_items` history.
    - *Mitigation*: Migrate to a `deleted_at` soft-delete pattern for full audit trails.

4. **WebSocket Scalability**: Socket.io connections are stateful and tied to a single process.
    - *Mitigation*: Use a Redis adapter for Socket.io to enable horizontal scaling across multiple workers.