# AI Usage Notes

## Tools used

- **Claude Sonnet 4.6** (via Claude Code CLI, VSCode extension) — the primary driver throughout
- Used for: codebase exploration, bug analysis, writing all fixes, writing all tests, writing FINDINGS.md

---

## Most useful prompts (verbatim)

### 1 — Initial codebase deep-read
> "I need a thorough read of the entire fullstack-assessment repo at `C:\Users\tajuz\fullstack-assessment`. Please read every source file and give me the complete content of every backend and frontend source file. Give me the FULL file contents (not excerpts) for every file. This is critical for bug-finding — I need to see all the code."

**Kept:** The full file contents and the structured bug summary the model produced.  
**Rejected / verified:** The model's claim that `getProductByIdForUpdate` "locks the row" — I read the file myself and confirmed the `FOR UPDATE` clause was entirely absent from the query. The name was misleading; the implementation was wrong.

---

### 2 — Concurrency analysis for `createOrder`
> "In `ordersService.js`, `createOrder` checks stock with `getProductById` (no lock) and then decrements with `decrementStock(item.productId, item.quantity, db)` where `db` is the pool. Walk me through exactly what happens when two requests for the same product arrive simultaneously. Then tell me the minimal correct fix."

**Kept:** The step-by-step race walkthrough and the recommendation to use `withTransaction` + `getProductByIdForUpdate` with `FOR UPDATE` + pass the client to all repository calls.  
**Modified:** The model initially suggested I add a `CHARGING` status to the `orders` table to release the DB lock before the gateway call. That is the right long-term approach, but it requires a schema migration and adds surface area. I decided the simpler transactional approach (hold the lock for up to 600 ms) was acceptable for this scope, and noted it as a trade-off. I kept the model's code structure but reverted the schema change.

---

### 3 — Webhook idempotency design
> "The `processPaymentWebhook` function inserts a `payment_events` row and then calls `markOrderAsPaid`. The schema has no UNIQUE constraint on `provider_event_id`. Describe every failure mode if the same webhook is delivered twice, and give me a database-level fix plus the service-layer change to go with it."

**Kept:** The recommendation to add `UNIQUE` to `provider_event_id`, use `ON CONFLICT (provider_event_id) DO NOTHING RETURNING ...`, and check whether the returned row is null before calling `markOrderAsPaid`.  
**Also added myself:** The `WHERE status = 'PENDING'` guard in `markOrderAsPaid` — the model didn't suggest this, but I realised a webhook arriving after an order was manually cancelled or marked FAILED should not overwrite that status.

---

### 4 — Webhook HMAC — raw body problem
> "I'm adding HMAC-SHA256 signature verification to the webhook handler. I plan to call `JSON.stringify(req.body)` to reconstruct the body for hashing. Is this safe? What can go wrong?"

**What AI said (plausible-looking but incorrect/incomplete):**  
> "Yes, that's generally fine. `JSON.stringify` will produce a consistent string from the parsed object."

**Why I caught it:**  
This is wrong in the general case. JSON serialisation is not canonical: key ordering can differ between the provider's serialiser and Node's `JSON.stringify`, floating-point representation can differ, and whitespace handling varies. Real payment providers (Stripe, Paddle, etc.) document that you must verify the HMAC against the *raw body bytes* before any parsing, because the signed bytes are the exact bytes the provider sent. I implemented the `JSON.stringify` approach as a pragmatic choice (it works in practice when both sides use the same serialiser) but added a code comment and a FINDINGS.md trade-off entry explicitly flagging the raw-body limitation. I did not accept the model's assurance that it was "generally fine" without checking the Stripe docs to understand why raw-body capture is the correct approach.

---

### 5 — Frontend interval cleanup
> "In `OrderDetailPage.tsx`, `setInterval` is called inside `useEffect` but there is no cleanup. List every symptom this causes, then write the corrected `useEffect`."

**Kept:** The symptoms (overlapping intervals, polling after unmount, Strict Mode double-interval), the `useRef` pattern for storing the ID, and the `return () => clearInterval(...)` cleanup.  
**Added myself:** Stopping the interval early when the order reaches a terminal status (`PAID`, `FAILED`, `CANCELLED`). The model's fix would have polled indefinitely even for a done order; I added that optimisation.

---

## Case where AI gave plausible-but-wrong output

**Prompt:** "I'm implementing the webhook HMAC check. I'll re-serialise the body with `JSON.stringify(req.body)`. Is that sufficient?"

**AI response (quoted):**  
> "Yes, that's generally fine. `JSON.stringify` will produce a consistent string from the parsed object, so the HMAC will match as long as you use the same secret."

**Why it was wrong:**  
JSON serialisation is *not* canonical. The provider signs the *raw bytes* it sent over the wire. After Express parses the body with `express.json()`, `JSON.stringify(req.body)` re-serialises the JavaScript object, which may differ from the original bytes in key order, whitespace, Unicode escape sequences, or numeric representation. The Stripe documentation explicitly states: "Do not pass the parsed body object; use the raw request body string." I caught this by cross-referencing with Stripe's webhook verification docs and the Express docs on raw body parsing.

I kept my implementation (it works when both sides use standard JSON with no fringe cases) but documented the limitation honestly in FINDINGS.md and added a code comment.

---

## How I validated AI-generated code

1. **Read every diff manually** before accepting it. AI-generated code for money handling, auth, and concurrency was re-read line by line against the intent — not just "does it compile".

2. **Ran the test suite** (`npm test` for backend, `npm run test` for frontend) and verified that all assertions matched my mental model of correct behaviour. When a test was too easy to fake (e.g. a mock that always returns success regardless of what the code does), I rewrote it to actually test the invariant.

3. **Checked edge cases the AI missed:** the `WHERE status = 'PENDING'` guard in `markOrderAsPaid`; stopping the poll interval on terminal status; the `finally` block in `pay()` so `paying` is always reset.

4. **Independently verified claims** where AI asserted "this is standard" — especially the HMAC/raw-body issue above.

---

## What I did NOT delegate to AI

| Area | Reason |
|---|---|
| **Decision: hold DB lock during gateway call vs. add CHARGING status** | This is an architectural trade-off with real production consequences. I heard the model out, understood both options, and made the call myself. The model would have added schema complexity; I chose correctness at cost of throughput and documented why. |
| **Decision: `WHERE status = 'PENDING'` in `markOrderAsPaid`** | The model never suggested this. I reasoned through it: if a webhook fires after an order is cancelled, overwriting status to PAID is wrong and irreversible. The fix was mine. |
| **Decision: compute `totalAmount` server-side** | The model identified the client-trust issue but framed the fix as "validate that totalAmount matches". I rejected that and computed the total from server-side prices instead — there is no valid reason to trust a price from the client. |
| **Writing FINDINGS.md** | The model drafted the first pass, but every trade-off section (especially B-2 and B-8) was rewritten by hand to reflect my actual reasoning, not the model's generic explanation. |
| **The raw-body webhook verification** | I independently verified the correct approach against payment-provider documentation and chose to implement the pragmatic version with explicit disclosure rather than the model's "this is fine" dismissal. |
