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

## Frontend

### Issue: <title>

- Where:
- Why:
- Impact:
- Fix:
- Trade-offs:

## Cross-cutting

### Issue: <title>

- Where:
- Why:
- Impact:
- Fix:
- Trade-offs:
