# AI Usage Notes

## 1. Tools used

- ChatGPT (GPT-5) and Claude (4.6 Sonnet) Free Version — used for debugging backend concurrency issues, payment idempotency design, and architecture guidance
- VS Code (manual coding + debugging)
- Node.js runtime + Postman for API testing

---

## 2. Prompt journal

### Prompt 1

What it produced:
Suggested row-level locking using `SELECT ... FOR UPDATE` and wrapping critical sections in transactions.

What I kept:
- Row-level locking approach (`FOR UPDATE`)
- Transaction-based protection for order updates

What I rejected:
- Initial suggestion to keep payment gateway calls outside transaction (this introduced race conditions)

---

### Prompt 2

What it produced:
Redis-based caching strategy using idempotency keys to prevent duplicate charges.

What I kept:
- Redis key (`idem:${key}`) pattern
- Returning cached responses for repeated requests

---

### Prompt 3

What it produced:
It suggested calling the payment gateway BEFORE starting DB transactions to avoid long locks.

What I rejected:
- This approach caused a potential double-charge race condition

What I did instead:
- Moved payment gateway call inside a locked transaction flow using `FOR UPDATE`

---

### Prompt 4

What it produced:
Suggested using UNIQUE constraints on `provider_event_id` and handling PostgreSQL error code `23505`.

What I kept:
- UNIQUE constraint on webhook event ID
- Safe handling of duplicate webhook retries

---

## 3. AI got it wrong

What was wrong:
This introduced a race condition where two concurrent requests could both
charge the same order before the database state was updated.

How I found out:
By reasoning about concurrent requests and simulating two parallel payment calls.

What I replaced it with:
- Moved payment gateway call inside a transaction protected by `SELECT ... FOR UPDATE`
- Ensured only one request can process payment at a time

---

## 4. Validation strategy

- Manual API testing using Postman
- Simulated multiple concurrent payment requests
- Verified idempotency behavior using repeated requests with same key
- Checked database state after transactions (orders, payments, webhook events)
- Reviewed PostgreSQL locking behavior (`FOR UPDATE`)
- Ensured failed transactions rollback correctly

---

## 5. What you did NOT delegate

- Payment flow architecture decisions
- Database transaction and locking strategy
- Concurrency control design (especially `FOR UPDATE` usage)
- Security-sensitive decisions (webhook deduplication, idempotency handling)

These were handled manually because they directly affect:
- money handling
- data integrity
- race condition safety

AI suggestions in these areas were verified carefully before applying.