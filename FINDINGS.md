# Findings

## Backend

### Issue: Race condition during stock decrement

- Where:
  - `backend/src/repositories/products.repository.js`
  - `backend/src/services/orders.service.js`

- Why:
  Stock validation and stock updates were previously handled as separate operations. Concurrent requests could therefore both pass validation before stock was decremented.

- Impact:
  Products could be oversold and stock values could become inconsistent under concurrent order attempts.

- Fix:
  Updated the stock decrement query to perform an atomic conditional update:

  ```sql
  UPDATE products
  SET stock = stock - $2,
      updated_at = NOW()
  WHERE id = $1
    AND stock >= $2
  RETURNING id, stock
  ```

  The service layer was also updated to reject orders when the stock update fails due to insufficient inventory.

- Trade-offs:
  The order creation flow still does not use a full database transaction. Multi-item orders could still partially succeed if one operation fails midway.

---

### Issue: Order creation flow lacked shared database client support

- Where:
  - `backend/src/repositories/orders.repository.js`

- Why:
  Order creation previously relied directly on the default database pool, making it harder to support transactional workflows consistently across related operations.

- Impact:
  Related database operations could become difficult to coordinate safely within a single transactional context.

- Fix:
  Updated the repository to accept an optional database client parameter:

  ```js
  async function createOrder(data, client = pool)
  ```

  This allows order operations to share the same database connection when transaction support is introduced.

- Trade-offs:
  Transaction handling itself has not yet been fully implemented.

---

### Issue: Invalid order quantities allowed

- Where:
  - `backend/src/services/orders.service.js`

- Why:
  Quantities were not validated to ensure values greater than zero.

- Impact:
  Users could attempt to create invalid orders containing zero quantities.

- Fix:
  Added quantity validation before processing orders.

- Trade-offs:
  Validation currently exists only at the application layer.

---

### Issue: Backend trusted client-provided totalAmount

- Where:
  - `backend/src/services/ordersService.js`

- Why:
  The backend accepted `totalAmount` directly from the request body.

- Impact:
  A malicious client could manipulate pricing data before submitting an order.

- Fix:
  Updated the order creation flow to calculate the total amount on the server using trusted product pricing data retrieved from the database.

- Trade-offs:
  Monetary calculations currently use JavaScript number arithmetic. A decimal-safe monetary library or integer-based currency representation would be safer in production systems.

## Frontend

### Issue: Search results did not reset correctly / stale filtering

- Where:
  - `frontend/src/pages/ProductsPage.tsx`

- Why:
  The search function relied on React state (`q`) immediately after calling `setQ()`. Since state updates in React are asynchronous, the `load()` function often used a stale value, causing inconsistent search behavior and preventing proper reset when the input was cleared.

- Impact:
  - Search results could become stale
  - Clearing the search input did not reliably restore full product list
  - Poor user experience due to inconsistent filtering behavior

- Fix:
  Updated the search handler to pass the latest input value directly into the `load()` function instead of relying on state:

  ```js
  onChange={(e) => {
    const value = e.target.value;
    setQ(value);
    load(value);
  }}

  
### Issue: Cart state is lost on page refresh

- Where:
  - `frontend/src/state/CartContext.tsx`

- Why:
  Cart state was stored only in React memory using `useState`, which resets on page reload.

- Impact:
  Users lose all cart items after refreshing the page, breaking the shopping flow and leading to poor user experience.

- Fix:
  Implemented localStorage persistence:
  - Cart is initialized from localStorage on app load
  - Cart state is saved to localStorage whenever it changes

- Trade-offs:
  localStorage is client-side only, not synchronized across devices or sessions, and can be cleared by the user.


### Issue: Out-of-stock products could still be added to cart

- Where:
  - `frontend/src/pages/ProductDetailPage.tsx`

- Why:
  The "Add to cart" action did not validate product stock before allowing items to be added.

- Impact:
  Users could add unavailable products to their cart, resulting in invalid cart states and potential checkout failures.

- Fix:
  Added frontend validation to:
  - Disable "Add to cart" button when stock is 0
  - Prevent execution of add-to-cart handler when product is out of stock

- Trade-offs:
  Frontend validation improves user experience but does not replace backend validation, which remains the authoritative source of truth.

  
### Issue: Polling interval was not cleaned up

- Where:
  - `frontend/src/pages/OrderDetailPage.tsx`

- Why:
  The polling interval created with `setInterval` inside `useEffect` was never cleared when the component unmounted or dependencies changed.

- Impact:
  Multiple polling intervals could accumulate over time, causing memory leaks, duplicated API requests, and stale state updates.

- Fix:
  Stored the interval reference and added a cleanup function using:

  ```js
  return () => clearInterval(interval);
  ```

  This ensures polling stops correctly when the component unmounts.

- Trade-offs:
  Polling still generates continuous network requests every 2 seconds. WebSockets or server-sent events would provide a more scalable real-time update solution in production systems.


  ### Issue: Unsafe rendering of untrusted HTML (XSS risk)

- Where:
  - `frontend/src/pages/ProductDetailPage.tsx`

- Why:
  Product descriptions were rendered using `dangerouslySetInnerHTML` without sanitization.

- Impact:
  Malicious HTML or JavaScript injected into product descriptions could execute in the browser, leading to Cross-Site Scripting (XSS) vulnerabilities.

- Fix:
  Removed usage of `dangerouslySetInnerHTML` and rendered product descriptions as plain text using standard React rendering.

- Trade-offs:
  Rich HTML formatting in product descriptions is no longer supported. If rich formatting becomes necessary, a sanitization solution such as DOMPurify should be introduced.


  ### Issue: Concurrent payment requests could double-charge an order

- Where:
  - `backend/src/services/ordersService.js`
  - `backend/src/repositories/ordersRepository.js`

- Why:
  Multiple concurrent payment requests could read the same order in `PENDING` state before either request updated the order to `PAID`.

- Impact:
  This race condition could result in duplicate payment processing, multiple successful charges, and inconsistent financial records.

- Fix:
  Added transactional row locking using PostgreSQL `FOR UPDATE` through a dedicated repository method (`getOrderByIdForUpdate`). Payment processing now occurs within a transaction while the order row is locked, ensuring only one request can process payment for an order at a time.

- Trade-offs:
  Holding row locks during payment processing slightly reduces concurrency and can increase transaction duration under high traffic, but guarantees payment consistency and prevents double charging.

  ### Issue: Duplicate payment webhooks could be processed multiple times

- Where:
  - `backend/src/services/ordersService.js`
  - `backend/src/db/schema.sql`

- Why:
  The `payment_events` table did not enforce uniqueness on `provider_event_id`, allowing the same webhook event to be inserted and processed repeatedly during retries.

- Impact:
  Duplicate webhook delivery could trigger repeated payment side effects, inconsistent order state transitions, and duplicated event records.

- Fix:
  Added a UNIQUE constraint on `provider_event_id` and handled PostgreSQL unique constraint violations (`23505`) during webhook processing to make webhook handling idempotent.

- Trade-offs:
  The implementation assumes each provider event ID is globally unique. If upstream providers violate this assumption, valid events could be rejected.


  ### Issue: Concurrent orders could oversell product stock

- Where:
  - `backend/src/services/ordersService.js`
  - `backend/src/repositories/productsRepository.js`

- Why:
  Product stock was validated before decrementing inventory, but the stock update itself was not atomic. Multiple concurrent requests could read the same stock value before updates completed.

- Impact:
  Concurrent purchases could reduce stock below zero and allow overselling of products.

- Fix:
  Updated stock decrement logic to use an atomic conditional update within a database transaction. Orders now lock inventory updates safely and rollback on failure.

- Trade-offs:
  The approach increases database write contention during high concurrency, but guarantees stock consistency.




## Cross-cutting

### Issue: Inconsistent payment gateway failure handling (throw vs return contract mismatch)

- **Where:**
  `src/services/paymentGateway.js` and `src/services/ordersService.js (chargeOrder)`

- **Why:**
  The payment gateway simulates failures using `throw new Error("Payment gateway declined")` instead of returning a structured response such as `{ success: false }`.

  However, the `chargeOrder` service expects a structured response with a `gatewayResponse.success` field to determine success or failure.

- **Impact:**
  - Inconsistent error handling between success and failure paths
  - Failure flow bypasses normal service logic structure
  - Makes idempotency handling and payment state tracking less predictable
  - Creates fragility when integrating with real-world payment providers
  - Harder to reason about system state transitions during failure cases

- **Fix:**
  Standardize the payment gateway contract so it always returns a consistent response object:

  ```js
  return {
    success: boolean,
    providerTxnId,
    chargedAmount
  }