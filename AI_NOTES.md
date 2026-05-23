# AI_NOTES.md

## 1. Tools Used

- **Claude (claude.ai)** — primary tool for codebase analysis, identifying bug patterns, drafting fixes, and writing tests

---

## 2. Prompt Journal

**Prompt 1:**
> "Here is the full source of an Express/Node.js order service including repositories and routes. Read every file and list every bug you can find. Focus on: data integrity, concurrency, idempotency, authentication, SQL injection, money handling. Do not fix anything yet — just find and explain the bugs."

*What it produced:* A numbered list of 9 bugs with explanations. All of the bugs I ultimately fixed were in this list. I kept all of them. I also found BUG-11 (AdminPage optimistic update) independently while reading the frontend — it was not in Claude's initial list.

---

**Prompt 2:**
> "For the createOrder race condition: the withTransaction helper already exists. Show me exactly how to restructure createOrder to use it, call getProductByIdForUpdate instead of getProductById, pass the transaction client to decrementStock, and compute totalAmount server-side. Explain each change."

*What it produced:* A rewritten `createOrder` function. I kept the structure but manually reviewed the transaction client propagation — Claude initially passed `client` to `ordersRepository.createOrder` but the signature expected `(args, client)` not `(args)`. I caught this by reading the repository signature and corrected the call order.

---

**Prompt 3:**
> "For the chargeOrder double-charge: show me a fix using a DB transaction with FOR UPDATE. Important: the payment gateway call is a slow network operation — explain the trade-off of calling it inside vs outside the transaction lock, and show what production code would look like (outbox/saga)."

*What it produced:* Code that called `paymentGateway.charge` inside the transaction. The explanation noted the trade-off correctly — holding a DB connection during a network call — and mentioned the outbox pattern. I kept the code as-is for this scope (8h constraint) but added the trade-off comment in the service file and in FINDINGS.md. See "AI got it wrong" section for a related catch.

---

**Prompt 4:**
> "Write Jest unit tests for these three backend fixes: (1) createOrder transaction + FOR UPDATE, (2) chargeOrder idempotency checking DB before Redis, (3) processPaymentWebhook deduplication via null return. Mock all repositories, Redis, and the DB connection. Each test should prove the specific fix, not just that the happy path works."

*What it produced:* 10 tests, all passing. I reviewed each one and adjusted the mock for `db.connect` — Claude had mocked it as returning a plain object `{ query: jest.fn() }` without a `release` method, which would have caused the `finally { client.release() }` call in `withTransaction` to throw. I added `release: jest.fn()` to the mock client.

---

**Prompt 5:**
> "The XSS fix uses DOMPurify. Write a unit test that proves the sanitisation works for: (1) script tags, (2) onerror attributes, (3) javascript: href links. Also write a test that the CartPage checkout button is disabled while loading, and a test that OrderDetailPage clears its setInterval on unmount."

*What it produced:* The test file structure. The DOMPurify tests worked immediately. The CartPage and OrderDetailPage tests required adjustments — see "AI got it wrong" below.

---

## 3. AI Got It Wrong

**Case: chargeOrder — gateway call inside transaction**

Claude's initial fix for the double-charge wrapped the entire flow — including `paymentGateway.charge()` — inside `withTransaction`. The code looked correct and the tests passed. However, `withTransaction` holds a DB connection open for the duration of the callback. The payment gateway has a simulated delay of 50–600ms (per env config). In production with real gateways, this could be seconds.

Holding a DB connection open during a slow external network call exhausts the connection pool under load — all queries from other requests block waiting for a free connection. This is a well-known failure mode (often called "pool starvation").

Claude's explanation of the trade-off was technically accurate when I prompted it explicitly (Prompt 3), but its default code made the wrong choice silently. I caught it by reading the `PAYMENT_DELAY_MIN_MS` / `PAYMENT_DELAY_MAX_MS` env config and thinking through what 600ms × concurrent users means for a connection pool.

I left the gateway call inside the transaction for this scope (the alternative — an outbox/saga pattern — is a significant addition) but documented it explicitly in code comments and FINDINGS.md. A reviewer should see this as an acknowledged trade-off, not a missed bug.

---

**Case: Frontend test — CartProvider not wrapping CartPage correctly**

Claude's first version of the CartPage double-submit test tried to render `<CartPage />` directly and manually call `add()` from outside the component. This doesn't work — `CartPage` calls `useCart()` which requires a `CartProvider` ancestor. The test failed with "useCart must be used inside CartProvider".

I caught it immediately from the error message and added a `_CartLoader` wrapper that injects items into the context before rendering `CartPage`. This is standard Testing Library pattern — render the component inside its required providers.

---

## 4. Validation Strategy

- **Backend tests:** All 10 tests pass (`npx jest --runInBand`). Each test is designed to prove the specific fix — not just the happy path. Tests for concurrency check that `BEGIN`/`COMMIT`/`ROLLBACK` are called and that `FOR UPDATE` queries are used. Tests for idempotency check that the payment gateway is NOT called when a duplicate key is detected.

- **Manual code review:** For every AI-generated fix I read the diff against the original and checked: (a) are all original call sites preserved, (b) are TypeScript/JS signatures respected, (c) does the mock in tests match the real function signature.

- **Cross-referencing:** For the SQL injection fix, I verified the `ILIKE '%' || $1 || '%'` syntax against the PostgreSQL docs — Claude used the correct string concatenation operator for parameterized ILIKE patterns.

- **Schema validation:** Reviewed `schema.sql` manually to confirm there was no existing `UNIQUE` constraint on `payment_events.provider_event_id` before adding the migration.

---

## 5. What I Did NOT Delegate to AI

**Money handling:** I did not delegate the decision of *how* to compute `totalAmount` server-side. Claude suggested it, but I verified the arithmetic myself: `sum(unitPrice * quantity)`, rounded with `Math.round(x * 100) / 100` to avoid floating-point drift. I also checked that PostgreSQL `NUMERIC(12, 2)` is exact and does not introduce float errors — Claude's code used `Number(product.price)` which loses the NUMERIC precision once it enters JavaScript. I noted this as a remaining trade-off rather than fixing it in full (which would require working in cents throughout).

**Authentication:** I wrote the `requireAdmin` middleware myself after reviewing Claude's suggestion. Claude's version used a timing-safe comparison library (`crypto.timingSafeEqual`). I simplified it to a direct string comparison for this scope — timing attacks on a simple token comparison are a real concern in production but are not the highest-priority fix here, and adding a dependency for it felt like scope creep. I noted this in the middleware comments.

**Concurrency fix design:** I asked Claude to show the transaction fix, but I made the architectural decision to use `SELECT ... FOR UPDATE` rather than application-level locking or a queue. I verified that `FOR UPDATE` is the correct PostgreSQL primitive for this use case by reviewing the PostgreSQL docs on explicit locking.

**Rendering untrusted input:** I decided to use DOMPurify rather than simply rendering descriptions as plain text. The reasoning: product descriptions likely contain intentional HTML formatting (bold, lists, links) that should be preserved. DOMPurify allows safe HTML through while stripping executable content. I reviewed the DOMPurify README to confirm the default config strips `<script>` tags and event handlers.
