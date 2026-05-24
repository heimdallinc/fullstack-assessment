# Assessment Findings & Architecture Review

## Backend Correctness & Data Integrity

### 1. Concurrency Race Conditions
* **Issue:** The `createOrder` service lacked atomic transactions and row-level locks, leading to stock overselling when multiple users purchased the same item simultaneously.
* **Fix:** I wrapped operations in a `withTransaction` block and used `SELECT ... FOR UPDATE` in the repository layer to lock rows until the transaction commits.
* **Trade-off:** Row-level locking adds minimal latency but is safer than optimistic concurrency for inventory.

### 2. Idempotency Failures
* **Issue:** `chargeOrder` checked for existing keys in Redis but didn't block subsequent requests effectively, leading to potential double-charging.
* **Fix:** Implemented an atomic `SETNX` lock in Redis. If a process is already handling that key, subsequent requests return a `409 Conflict`.
* **Trade-off:** We rely on Redis availability; if Redis fails, the system defaults to strict transaction-only safety, losing the pre-charge check.

### 3. Blind Webhook Processing
* **Issue:** Webhooks would trigger status updates without checking if the order was already paid.
* **Fix:** Added a state guard (`status === 'PENDING'`) and wrapped the webhook handler in a transaction with a unique database constraint on the `provider_event_id` to prevent duplicate processing.

## Security

### 1. SQL Injection
* **Issue:** Raw template literals were used for product searches in `listProducts`.
* **Fix:** Replaced all raw strings with parameterized `$1` queries.

### 2. Unprotected Admin Endpoints
* **Issue:** Admin routes were accessible without auth tokens.
* **Fix:** Implemented a mandatory `Authorization: Bearer` middleware across all `/admin` routes.

## Frontend State & UX

### 1. XSS Vulnerability
* **Issue:** `ProductDetailPage` rendered descriptions using `dangerouslySetInnerHTML`.
* **Fix:** Integrated `dompurify` to strip malicious tags before rendering.

### 2. UI Concurrency (Double-Submit)
* **Issue:** Checkout buttons could be clicked multiple times.
* **Fix:** Added `disabled` states bound to request lifecycle variables (`paying`/`checkingOut`) and implemented a loading spinner.

### 3. Memory Leaks
* **Issue:** `OrderDetailPage` used `setInterval` for polling without clearing it on unmount.
* **Fix:** Added a `useEffect` cleanup function to `clearInterval` when the component unmounts.