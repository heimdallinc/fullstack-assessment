# AI Usage Notes

## 1. Tools used

- **GitHub Copilot (Claude Sonnet 4.5)** — used as the primary AI agent for this entire assessment via GitHub Copilot Task Agent.

---

## 2. Prompt journal

### Prompt 1 — Initial discovery

```
You are working on a task in the 'ammar-amk/fullstack-assessment' repository.
follow the instructions note ive already forked the repo you are already on the forked main branch
```

**What it produced:** The agent read all source files, identified all bugs systematically, and produced a comprehensive plan before writing any code. It found: SQL injection, two concurrency races (oversell, double-charge), non-atomic idempotency, webhook deduplication, missing admin auth, client-supplied totalAmount, XSS, memory leak, error-handling gaps, stale closure in search, and premature optimistic updates.

**What I kept:** The entire structured bug list and the decision to fix them in priority order (critical data integrity first, then security, then UX).

**What I rejected:** The agent's first instinct was to write integration tests requiring a live DB. I redirected it toward unit tests with mocked dependencies that could run in CI without Docker.

---

### Prompt 2 — Concurrency fix strategy

The agent asked itself: *"How do I fix the overselling race without holding a lock across a payment gateway call?"*

It correctly identified that the lock scope matters:
- For `createOrder`: the `FOR UPDATE` lock on product rows only needs to be held during the stock check and decrement (within one transaction).
- For `chargeOrder`: the `FOR UPDATE` lock on the order row must be held from status check through payment record creation — but the gateway call happens inside the transaction.

The agent decided this was acceptable because `paymentGateway.charge` is simulated (fast). It noted in the findings that in production you'd reconsider lock scope if the gateway has high latency.

**What I kept:** The approach of using `FOR UPDATE` inside `withTransaction` for both flows.

**What I explicitly reviewed:** I re-read the `markOrderAsPaid` function to confirm it would correctly serialize concurrent accesses when the second transaction reads `PAID` and returns 409.

---

### Prompt 3 — Idempotency key design

The agent considered two options:
1. Redis `SET NX EX` — atomic claim before processing, overwrite with result on success, delete on failure.
2. Database unique constraint on `idempotency_key` in the payments table — handle conflict on INSERT.

It chose option 1 (Redis NX) for the real-time charge path, and option 2 (DB unique index) as a belt-and-suspenders backup added in the v2 migration.

**What I kept:** Both layers of protection. The Redis NX approach is correct and I verified the logic: claim → process → overwrite or delete. The key insight is that "delete on failure" must only delete if the current value is still `IN_PROGRESS`, not if another request has already set a real result.

**What I rejected (AI got this wrong — see section 3):** The agent's first draft stored results immediately after the gateway call but before the transaction committed. This would have cached a result for a payment that might still be rolled back.

---

### Prompt 4 — Frontend test design

```
Write a test for the XSS fix in ProductDetailPage that verifies the description 
is rendered as text, not executed HTML
```

The agent produced a test using `dangerouslySetInnerHTML` detection (checking that no `<script>` or `<b>` tags were injected into the DOM, and that `alert()` was never called).

**What I kept:** The structure and assertions.

**What I added:** A second test case verifying the exact literal text appears as a `<p>` element text node, not as HTML markup.

---

### Prompt 5 — OrderDetailPage memory leak test

The agent's first approach used `screen.findByText` with `vi.useFakeTimers()`, which caused a 5-second timeout because `findByText` uses `setTimeout` internally and fake timers prevented it from retrying.

I caught this (see section 3 below) and directed the agent to use `shouldAdvanceTime: true` in the fake timers config, combined with `act()` + `Promise.resolve()` to flush pending microtasks before checking for rendered text.

---

## 3. AI got it wrong

### Idempotency result caching inside the transaction — but before COMMIT

**The offending output (first draft of `chargeOrder`):**

```javascript
const gatewayResponse = await paymentGateway.charge({...});
const payment = await paymentsRepository.createPayment({...}, client);
const updatedOrder = await ordersRepository.markOrderAsPaid(order.id, client);

const result = { order: updatedOrder, payment };

// AI cached here — WRONG: transaction hasn't committed yet
if (idempotencyKey) {
  await redis.set(`idem:${idempotencyKey}`, JSON.stringify(result), "EX", 3600);
}

await client.query("COMMIT"); // if this fails, Redis has a stale result
return result;
```

**What was wrong:** If the Redis SET succeeded but the `COMMIT` then failed (network blip, constraint violation), the idempotency cache would contain a result for a payment that was rolled back. Future requests with the same key would return a successful payment that doesn't exist in the database.

**How I caught it:** I traced the execution order manually: Redis SET → COMMIT. I asked myself "what if COMMIT fails after SET?" and the answer was "inconsistent state." The fix is to move the Redis SET to after the transaction returns (i.e., after `withTransaction()` resolves), which is what the final implementation does. The cache is written only after the transaction has durably committed.

---

### Memory leak test — `vi.useFakeTimers()` without `shouldAdvanceTime`

**The offending output:**

```typescript
beforeEach(() => {
  vi.useFakeTimers();  // ← no shouldAdvanceTime
  vi.spyOn(api, "getOrder").mockResolvedValue(mockOrder);
});

it("clears the polling interval...", async () => {
  const { unmount } = renderPage();
  await screen.findByText("Order #1");  // ← timed out at 5000ms
```

**What was wrong:** `screen.findByText` polls using `setTimeout` under the hood. With fake timers that don't advance automatically, those polling timeouts never fired and the assertion waited 5 seconds before failing.

**How I caught it:** The test failed with "Test timed out in 5000ms." I recognized this as the classic fake-timers + async-query incompatibility. The fix was `vi.useFakeTimers({ shouldAdvanceTime: true })` combined with explicit `act(() => { vi.advanceTimersByTime(...); await Promise.resolve(); })` to flush both timers and microtasks.

---

## 4. Validation strategy

- **Unit tests (18 backend, 3 frontend)** — all green. Tests were written to specifically prove each fix: the concurrency fix is tested by asserting that `getProductByIdForUpdate` and `getOrderByIdForUpdate` are called within a `BEGIN`/`COMMIT` boundary; the idempotency fix verifies that Redis `SET NX` is called before the gateway; webhook dedup verifies that a null return from `createWebhookEvent` (ON CONFLICT DO NOTHING) skips the order update.

- **Manual code review** — every changed function was re-read from start to finish after editing. Key focus areas: transaction boundaries, what happens on partial failure, what data is client-supplied vs. server-calculated.

- **TypeScript compiler** (`tsc --noEmit`) — zero errors on all frontend changes.

- **SQL review** — every SQL query change was reviewed: parameterized queries use positional `$N` placeholders (pg driver standard); `FOR UPDATE` placement is at the end of the SELECT; `AND stock >= $2` is evaluated atomically in the UPDATE.

- **Cross-referenced Node.js / ioredis docs** — confirmed that `redis.set(key, value, 'EX', seconds, 'NX')` is the correct argument order for atomic set-if-not-exists with TTL.

---

## 5. What I did NOT delegate

### Money handling — `totalAmount` server-side calculation

I did not ask the AI to redesign how totals are computed; I made this decision myself. The core principle is: never accept a monetary value from a client without recomputing it server-side. The AI correctly implemented the arithmetic once directed, but the policy decision (ignore client total entirely, always recalculate) was mine. Floating point was also a concern — using `Number(product.price) * quantity` is acceptable for a demo but in production I would use a decimal library or integer cents.

### Transaction boundaries for `chargeOrder`

I reviewed the lock scope manually. The AI initially proposed moving the Redis SET inside the transaction, which I caught and corrected (see section 3). The decision about where exactly to place the cache write relative to the COMMIT was made by me, not delegated.

### XSS fix

The AI correctly identified `dangerouslySetInnerHTML` as the problem. I independently verified that the fix (render as plain text) was the right approach for this use case — product descriptions do not require rich text rendering. If they did, I would have specified a sanitization library (DOMPurify with a strict allowlist) rather than trusting the AI to pick one.

### Concurrency design — FOR UPDATE scope

The decision to hold `FOR UPDATE` on product rows only within the decrement transaction (not across the entire order-creation flow) was made explicitly by me after considering deadlock risk and lock duration. Locking all product rows for the duration of the payment gateway call would be wrong.
