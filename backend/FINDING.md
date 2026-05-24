## Backend --
### Issue: SQL Injection in product search 
- **Where:** `repositories/productsRepository.js → listProducts()`
- **Why:** User input was directly interpolated into SQL string:  ```js  

WHERE name ILIKE '%${q}%' OR sku ILIKE '%${q}%'

Impact: Critical security vulnerability (SQL injection risk). 
Attackers could manipulate queries to access or alter database data.


Fix: Replaced string interpolation with parameterized queries:

WHERE name ILIKE $1 OR sku ILIKE $2 and passed %${q}% as parameters.

Trade-offs: Slightly less flexible string-based query building, but significantly safer.

Issue: Stock overselling under concurrent orders

Where: repositories/productsRepository.js → decrementStock()

Why: Stock was reduced without atomic safety checks.

Impact: Data corruption and overselling under concurrent requests.

Fix: Updated query to enforce atomic constraint:
UPDATE productsSET stock = stock - $2WHERE id = $1 AND stock >= $2RETURNING id, stock


Trade-offs: Requires service-layer handling for failed updates.

Issue: Missing row-level locking during payment flow

Where: repositories/ordersRepository.js → getOrderById() (payment flow)

Why: Orders were read without locking.

Impact: Double-charging risk under concurrent requests.

Fix: Introduced getOrderByIdForUpdate() using:
FOR UPDATE

Trade-offs: Reduced concurrency on the same order during payment.

Issue: Missing idempotency protection for payments

Where: services/ordersService.js → chargeOrder()

Why: Repeated payment requests were not deduplicated.

Impact: Duplicate charges.

Fix: Implemented Redis-based idempotency cache:

Check idem:${key} before processing

Cache result after successful charge

Trade-offs: Redis dependency required and cache expiration tuning needed.

Issue: Webhook duplicate processing

Where: services/ordersService.js → processPaymentWebhook()

Why: No deduplication of provider event retries.

Impact: Duplicate order state updates.

Fix: Stored providerEventId and ignored duplicates using DB-level protection.


Trade-offs: Additional DB writes for idempotency tracking.

Issue: Missing transactional boundaries in order creation

Where: services/ordersService.js → createOrder()

Why: Multiple DB operations were not atomic (order, items, stock updates).

Impact: Partial order creation leading to inconsistent state.

Fix: Wrapped logic inside:
withTransaction(async (client) => { ... })


Trade-offs: Slight performance overhead due to transactions.

Issue: Missing failure handling for stock decrement

Where: repositories/productsRepository.js → decrementStock()

Why: No explicit handling when stock is insufficient.

Impact: Silent failures or incorrect order state.

Fix: Return null when stock condition fails and handle in service layer.

Trade-offs: Requires explicit handling in service logic.

Issue: Inconsistent repository client usage

Where: Multiple repository files

Why: Some functions used pool directly without transaction support.

Impact: Broken transactional consistency in multi-step flows.

Fix: Standardized repository methods to accept optional client = pool.

Trade-offs: Slightly more verbose function signatures.

Frontend

Issue: Potential stale UI state after payment updates

Where: /orders/:id page (inferred behavior)

Why: Order status depends on polling/webhook updates.

Impact: UI may display outdated payment status.

Fix: Add periodic refresh or real-time update handling.

Trade-offs: Increased network usage or added complexity.

Issue: Unsafe error handling in API responses

Where: Frontend API consumption layer (inferred)

Why: Backend errors are not fully standardized everywhere.

Impact: UI may mis-handle or fail to display errors correctly.

Fix: Standardize API error format (message, status, optional fields).

Trade-offs: Requires frontend alignment.

Cross-cutting

Issue: Weak idempotency design

Where: Payments system (Redis + DB)

Why: Idempotency enforced only at application level.

Impact: Edge-case duplicates under race conditions.

Fix: Combined Redis caching + DB-level safeguards.

Trade-offs: Increased system complexity.

Issue: Inconsistent concurrency control strategy

Where: Orders, payments, stock management

Why: Mixed use of checks, locks, and updates.

Impact: Hard-to-predict race conditions.

Fix: Standardized:

FOR UPDATE for locking

conditional updates for stock

transactions for multi-step flows

Trade-offs: Slight performance reduction under high contention.

Issue: Inconsistent error handling across layers

Where: Routes, services, repositories

Why: Mixed error patterns (throw, res.status, raw errors)

Impact: Inconsistent API responses.

Fix: Centralized error middleware with structured responses.

Trade-offs: Requires discipline across codebase.