# AI Usage Notes

## 1. Tools used

- Claude Code (Claude Sonnet 4.6) via VS Code extension

---

## 2. Prompt journal

### Prompt 1

```
Review backend/src/services/ordersService.js. The createOrder function reads
product stock then decrements it in two separate calls. Is this safe under
concurrent requests? What would happen with two simultaneous orders for the
same product?
```

Correctly identified the TOCTOU race. Kept the transaction structure. Rejected its suggestion to use `getProductById` inside the transaction — specified `getProductByIdForUpdate` explicitly before accepting.

---

### Prompt 2

```
Refactor chargeOrder in ordersService.js to use a withTransaction helper.
The helper should live in db/withTransaction.js, wrap BEGIN/COMMIT/ROLLBACK
and client.release(), and accept an async callback that receives the client.
Use getOrderByIdForUpdate instead of getOrderById inside the callback.
```

Created `db/withTransaction.js` correctly and rewrote `chargeOrder`. Placed the Redis idempotency write inside the callback — caught and corrected (see Section 3). Everything else kept.

---

## 3. AI got it wrong

`chargeOrder` refactor: Redis write placed inside the `withTransaction` callback.

```js
// ❌ Inside callback — runs before COMMIT
const result = await withTransaction(async (client) => {
  const order = await ordersRepository.getOrderByIdForUpdate(orderId, client);
  // ... status check, gateway call, payment insert, markAsPaid ...
  if (idempotencyKey) {
    await redis.set(`idem:${idempotencyKey}`, JSON.stringify({ order: updatedOrder, payment }), "EX", 3600);
  }
  return { order: updatedOrder, payment };
});
```

Wrong: `withTransaction` calls `COMMIT` after the callback resolves. A failed commit leaves a stale Redis entry — the next request reads "paid" from cache while the order remains `PENDING` in Postgres.

```js
// ✅ Outside callback — runs only after successful COMMIT
const result = await withTransaction(async (client) => {
  const order = await ordersRepository.getOrderByIdForUpdate(orderId, client);
  // ... status check, gateway call, payment insert, markAsPaid ...
  return { order: updatedOrder, payment };
});
if (idempotencyKey) {
  await redis.set(`idem:${idempotencyKey}`, JSON.stringify(result), "EX", 3600);
}
return result;
```

Caught by reading `withTransaction.js` — `COMMIT` is called after `await fn(client)` returns.

---

## 4. Validation strategy

- **Line numbers:** Every path and line number in `FINDINGS.generated.md` verified against the source before finalising.
- **Call-chain tracing:** `/orders/undefined` traced manually — missing `return` inside `withTransaction` callback → `undefined` → empty HTTP body → `.catch(() => ({}))` → `order.id` undefined → broken URL.
- **CORS spec:** `origin: '*'` + `credentials: true` verified against the Fetch specification — credentialed requests require a non-wildcard origin.
- **Redis placement:** Read `withTransaction.js` to confirm `COMMIT` runs after the callback, making an inside-callback Redis write premature.
- **TypeScript guard:** Removing `totalAmount` from the `createOrder` signature in `api.ts` causes a compile error at every call site that still passes it.

---

## 5. What was not delegated to AI

- **`totalAmount` trust boundary:** Traced the field from `CartPage.tsx` and `ProductDetailPage.tsx` through the API call to `ordersService` myself. The model documented the backend side; it missed that the fix was frontend-only removal.
- **Admin auth middleware:** Wrote the inline `Authorization` header check directly — single string comparison against an env var, no library, minimal attack surface.
- **Transaction scope:** Determined what each transaction must cover and for how long. The model implemented correctly once scope was specified; the scope came from manual race-window analysis.
- **`dangerouslySetInnerHTML`:** Changed to `<p>{product.description}</p>` without a sanitization library — no HTML is required in descriptions, so not treating the field as HTML removes the attack surface entirely.
