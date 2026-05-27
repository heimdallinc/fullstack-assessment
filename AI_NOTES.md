# AI Usage Notes

## 1. Tools used

- Claude (Anthropic) — used as an implementation and code-review assistant
  throughout: triaging the seeded bugs, drafting fixes and tests, and building
  the admin UI work. My workflow was to specify intent, review every diff, and
  push back or re-specify when the output was wrong or incomplete.
- Local tooling for validation: `jest` (backend tests) and manual `curl` /
  browser testing against the docker-compose Postgres + Redis stack.

## 2. Prompt journal

### Prompt 1 — Triage with adversarial framing

```
You are reviewing a deliberately bug-seeded Node/Express + PostgreSQL + Redis
and React/TypeScript repository. The happy path works; the bugs are logical,
security, concurrency, and UX issues, not syntax errors.

Audit the whole codebase and produce a prioritized list of issues grouped as
Backend / Frontend / Cross-cutting. For each issue give: the exact file and
function, the root cause, the concrete failure scenario (e.g. the interleaving
that triggers a race), the impact category (money, data integrity, security,
UX), and a production-appropriate fix. Assume the most damaging interpretation
of each weakness. Do not write final code yet — give me the plan so I can drive
each fix individually.
```

What it produced: a complete grouped issue list (oversell, double-charge,
webhook replay, SQL injection, open admin routes, XSS, polling leak, float
money, etc.) with failure scenarios. **Kept:** the issue inventory and fix
direction. **Rejected:** treating it as final code — I deliberately asked for a
plan and then implemented each fix in isolation so I could verify the
concurrency reasoning myself (see section 3).

### Prompt 2 — Concurrency-safe backend mutations (oversell + idempotency + dedup, merged)

```
Make these three flows correct under concurrency, in PostgreSQL with the `pg`
pool. For each, show the transaction boundaries and locking explicitly and
explain why the chosen approach is safe under two simultaneous requests:

1. createOrder: today it reads stock, checks it, then decrements in separate
   queries with no lock, so concurrent orders oversell. Make the
   check-and-decrement atomic.
2. chargeOrder: today idempotency is a Redis read-through cache written only
   after charging, so concurrent identical requests double-charge. Make it
   genuinely idempotent and safe against double-charge.
3. payment webhook: today every delivery re-marks the order paid and there is
   no uniqueness on the event id, so replays are processed repeatedly.
   Deduplicate at the database level.

Prefer database-level guarantees (row locks, unique constraints) over
application-level coordination. Call out any remaining failure window honestly
rather than claiming it is fully solved.
```

What it produced: `SELECT ... FOR UPDATE` inside transactions for stock, a
unique index plus order-row lock for charging, and a unique
`provider_event_id` with `23505` handling for the webhook. **Kept:** all three
database-level approaches. **Changed myself:** deterministic lock ordering by
sorted product id (to avoid deadlocks) and merging duplicate productIds before
locking. **Rejected:** the Redis-only idempotency variant it first offered (see
section 3).

### Prompt 3 — Schema versioning

```
I need to add a UNIQUE constraint on payment_events.provider_event_id and a
partial unique index on payments.idempotency_key, without editing the original
schema.sql. Give me a versioned migration system: keep schema.sql as the
baseline, add numbered migration files applied in order, and track which have
run in a schema_migrations table so each runs exactly once. Make every
migration idempotent so re-running is safe, and run each inside its own
transaction.
```

What it produced: a `schema_migrations` tracking table, a numbered
`migrations/` folder, and a runner that records applied versions. **Kept:** the
tracking-table design with idempotent SQL (`CREATE ... IF NOT EXISTS`, and a
guarded `ADD CONSTRAINT` via a `DO $$` block since Postgres has no
`ADD CONSTRAINT IF NOT EXISTS`). **Rejected:** an earlier untracked
"run-every-file" variant as too fragile.

### Prompt 4 — Admin product UI: modal create + safe inline edit (merged)

```
In the React admin page, implement two things with production-grade UX:

(A) An accessible "add product" modal: role="dialog", aria-modal,
labelled title, focus moved to the first field on open, Escape and backdrop
click to close, closing blocked while a submit is in flight. Validate input
client-side, guard against double-submit, close on success, and show create
errors inline in the dialog.

(B) Inline editing of existing product rows with these exact rules:
- only one row editable at a time;
- clicking outside the active row locks it back to read-only;
- the Save button is enabled only when a field has actually changed from its
  original value (reverting a field back to its original must disable Save);
- Save must REMAIN enabled after the row is locked by clicking outside, as long
  as an unsaved change exists — i.e. locking the row must not discard the draft.

Keep editable-state and dirty-state as separate concerns so these rules do not
conflict. Use optimistic updates with rollback on failure.
```

What it produced: the modal and the single-`editableRow` inline editor.
**Kept:** the separation of "editable" (can type) from "dirty" (has changes),
the click-outside lock that preserves the draft, and optimistic-update-with-
rollback. **Corrected myself:** an earlier attempt tied Save's enabled state to
the editable flag, which would have killed Save the moment the user clicked
outside — directly violating my fourth rule. I caught this from the requirement
and had the draft state decoupled from the editable state.

### Prompt 5 — Controlled numeric input that does not fight the user

```
This quantity <input type="number"> clamps its value with Math.max/Math.min on
every onChange, so clearing the field or typing a multi-digit number gets forced
back instantly and the field appears frozen. Fix it so the user can type freely
(including temporarily empty), while still guaranteeing the value committed to
checkout is an integer within [1, stock]. Explain where the clamp should run.
```

What it produced: separating the transient display text from the committed
number and clamping only on blur. **Kept:** the two-state approach (`qtyInput`
string for display, `quantity` number for logic). **Verified myself:** that
checkout sends the committed integer, not the raw text.

## 3. AI got it wrong

When I asked for an idempotent charge (Prompt 2), the model's first instinct was
to rely on the Redis cache as the guarantee:

```
if (idempotencyKey) {
  const cached = await redis.get(`idem:${idempotencyKey}`);
  if (cached) return JSON.parse(cached);
}
// ... charge gateway ...
await redis.set(`idem:${idempotencyKey}`, JSON.stringify(result), "EX", 3600);
```

This is the same shape as the seeded bug. It looks safe but the cache is written
only *after* the gateway charge, so two concurrent requests with the same key
both miss the cache, both call the gateway, and both write afterward — a
double-charge. Redis is also not a durable system of record for money.

How I caught it: I reasoned through the concurrent interleaving rather than
trusting the read-through-cache shape, and it matched exactly the double-charge
class the brief says was seeded. What I used instead: a partial UNIQUE index on
`payments.idempotency_key` (atomic and durable at insert time) plus a
`FOR UPDATE` lock on the order row so only one request performs the
PENDING->PAID transition. I also documented in FINDINGS the remaining gap — the
gateway call between transactions can charge without recording on a crash —
rather than claiming the simple fix was airtight.

A second, smaller correction: an early version of the admin inline editor tied
the Save button's enabled state to whether the row was editable, which would
have disabled Save the instant the user clicked outside — breaking my
requirement that Save persist while an unsaved edit exists. I caught it from the
requirement, not the diff, and had the dirty state separated from the editable
state.

## 4. Validation strategy

- Backend tests firing N parallel requests and asserting exactly one success and
  no negative stock (oversell), and exactly one payment row across concurrent
  charges with the same key (idempotency).
- A supertest auth-boundary test: 401 with no token, 401 with a wrong token, and
  pass-through with the configured `ADMIN_TOKEN`.
- An injection regression test passing a `UNION SELECT` payload as `?q=` and
  asserting a normal, non-crashing result.
- Manual reasoning through lock acquisition order for deadlock safety.
- Cross-referenced Postgres docs for `FOR UPDATE` semantics and error code
  `23505` (unique_violation).
- Manual UI testing: polling stops after payment; descriptions render as text
  not HTML; the quantity input increments and accepts multi-digit entry; the
  add-product modal validates and closes on success; only one product row edits
  at a time; click-outside locks the row while keeping Save active for a dirty
  row; double-submit guards disable buttons while in flight.

## 5. What I did NOT delegate

- **Money handling.** I decided the order total must be computed server-side in
  integer cents and that the client `totalAmount` is ignored entirely. I did not
  accept float arithmetic or any design that trusted client-sent totals.
- **Authorization.** I chose constant-time token comparison and the refusal of
  the default `change-me` token. Auth shortcuts from a model are a known failure
  mode, so I specified the security posture rather than accepting the first
  suggestion.
- **Concurrency and locking.** Lock acquisition order, merging duplicate
  productIds before locking, and re-checking state inside the transaction were
  my calls. Subtle interleavings are exactly where AI output looks plausible but
  is wrong (proven by the idempotency case above). I also judged the client-side
  SKU generation to be racy and insisted it be documented as a trade-off rather
  than presented as safe.
- **Rendering untrusted input.** I removed `dangerouslySetInnerHTML` outright
  rather than accepting any "just sanitize it" snippet, since React's default
  escaping fully covers a plain-text description; client-side angle-bracket
  stripping is only defence in depth, not the primary control.