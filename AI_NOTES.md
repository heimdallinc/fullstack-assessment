# AI Usage Notes

## 1. Tools used

- Zed Agent / GPT-5.5 inside the Zed editor.
- AI-assisted code review and implementation using the project workspace tools for file edits, test runs, and diagnostics.
- Local validation tools run from the terminal: Jest, Supertest, Vitest, React Testing Library, TypeScript, and npm scripts.

## 2. Prompt journal

Below are the most useful prompts or prompt intents from my assessment work. Some earlier linked Zed thread summaries preserved the topic and outcome but not always the exact original wording, so I have marked those cases clearly.

### Prompt 1

```
Payment Webhook Idempotency and Security
```

This was the focus of one of the most important review threads. The model helped identify that payment webhooks were dangerous if accepted without authentication and if provider retries were processed more than once.

What it produced:

- Require a shared webhook secret via `X-Webhook-Secret`.
- Compare the secret using `crypto.timingSafeEqual` instead of a naive string comparison.
- Add durable webhook deduplication with a unique constraint/index on `payment_events.provider_event_id`.
- Treat duplicate webhook events as successful no-ops instead of errors.
- Lock the order row before applying payment status updates.

What I kept:

- The shared-secret check.
- Timing-safe comparison.
- Database-backed webhook deduplication.
- Duplicate webhook no-op behavior.
- Tests around accepted/rejected webhook requests.

What I rejected or treated cautiously:

- I did not treat frontend behavior as part of webhook security. Webhooks are server-to-server and must be protected on the backend.
- I did not rely only on in-memory or Redis deduplication because webhook retries can happen after process restarts. The database uniqueness check is the durable source of truth.

### Prompt 2

```
Now I noticed we didn't use supertest to include any integration test and no frontend test at all, doesn't have to be much, just cover the essentials
```

What it produced:

- Added a focused Supertest integration spec for the Express app.
- Added Vitest, jsdom, React Testing Library, jest-dom, and user-event to the frontend test setup.
- Added minimal frontend tests for API behavior and cart behavior.

What I kept:

- `backend/src/app.integration.spec.js`, covering health checks, product routes, order creation, error propagation, and payment idempotency headers.
- `frontend/src/api.test.ts`, covering search query encoding, backend error propagation, and payment `Idempotency-Key` headers.
- `frontend/src/state/CartContext.test.tsx`, covering cart quantity capping, totals, and item removal.
- The `frontend` `test` script and Vitest config.

What I rejected or avoided:

- I did not try to add a large end-to-end browser suite because the request was to cover essentials, not to overbuild test infrastructure.
- I did not replace the existing unit tests. The service-level tests are still useful because they verify transaction and locking behavior more directly than route tests can.

### Prompt 3

```
Why were the checkout/payment tests written as unit tests instead of using supertest?
```

This prompt intent came from the linked discussion about test strategy.

What it produced:

- An explanation that the most serious checkout and payment bugs lived in service/repository behavior, not only HTTP routing.
- A distinction between unit tests for deterministic business logic and Supertest integration tests for HTTP wiring.

What I kept:

- Service-level tests for transaction behavior, stock locking, duplicate product aggregation, idempotency handling, and rollback behavior.
- Additional Supertest tests later as a complement, not as a replacement.

What I rejected or avoided:

- I did not accept the idea that Supertest alone is enough for concurrency-sensitive logic. Route tests can prove request/response wiring, but they do not precisely prove that rows are locked in the right order, transactions roll back, or payment idempotency checks happen before charging.

### Prompt 4

```
Review the order creation flow for ecommerce/fintech safety issues.
```

This prompt intent came from the backend review work summarized in the linked chat history.

What it produced:

- Identification that the original checkout flow could oversell stock under concurrent requests.
- Identification that the client-provided `totalAmount` should not be trusted.
- A safer design using transactions, `SELECT ... FOR UPDATE`, deterministic product locking order, duplicate product aggregation, and server-side total calculation.

What I kept:

- Transactional order creation.
- Product row locking before stock checks/decrements.
- Server-side total calculation.
- Duplicate product ID normalization.
- Tests for insufficient stock rollback and invalid quantity rejection.

What I rejected or treated cautiously:

- I did not trust client totals for money-sensitive logic.
- I did not rely on frontend quantity validation as the real stock protection. Frontend validation is only UX; backend validation is the security/correctness boundary.

### Prompt 5

```
Review the frontend for security and correctness issues after the backend fixes.
```

This prompt intent came from the frontend review work summarized in the linked chat history.

What it produced:

- Identification of unsafe product description rendering.
- Identification of order polling cleanup issues.
- Identification of payment double-submit UX problems.
- Identification of stale product search request/race behavior.
- Identification of cart checkout and admin optimistic update issues.

What I kept:

- DOMPurify sanitization before `dangerouslySetInnerHTML`.
- Polling cleanup in `OrderDetailPage`.
- `paying` state to prevent double-submit UX.
- Per-payment-attempt idempotency keys sent to the backend.
- Abort/debounce behavior for product search.
- More careful checkout/admin error states.

What I rejected or treated cautiously:

- I did not treat DOMPurify as a complete backend security strategy. It is useful client-side protection, but server-side validation/sanitization would still be worth considering for production.
- I did not treat disabled buttons as a security feature. They reduce accidental clicks, but backend idempotency is still required.

## 3. AI got it wrong

One concrete issue was the initial test strategy gap. Earlier AI-assisted work produced useful backend unit tests, but it did not add any Supertest integration tests or frontend tests. That left a plausible-looking validation story that was incomplete.

Offending assumption/output, in effect:

```
The backend service tests cover the important checkout and payment behavior, so the validation is sufficient.
```

What was wrong:

- The service tests were valuable, but they did not prove the HTTP layer was wired correctly.
- They did not prove headers like `Idempotency-Key`, `Authorization`, or `X-Webhook-Secret` were actually read from requests and passed to the right service calls.
- There was no frontend test coverage at all, even for essential behavior like API error handling, idempotency headers, or cart quantity capping.

How I detected it:

- I reviewed the repository and noticed that the existing backend tests were mostly service/repository or route-focused, and the frontend had no test framework configured.
- I specifically called out that there was no frontend test coverage and that Supertest should be used for integration-level HTTP coverage.

What I replaced it with:

- Added `backend/src/app.integration.spec.js` using Supertest.
- Added frontend Vitest setup in `frontend/vite.config.ts` and `frontend/package.json`.
- Added `frontend/src/api.test.ts` and `frontend/src/state/CartContext.test.tsx`.
- Ran backend Jest tests, frontend Vitest tests, and frontend TypeScript linting.

Another area where I was careful not to blindly trust AI was security around payment webhooks. A weak recommendation would have been something like:

```
Check a shared secret with `received === WEBHOOK_SECRET` and skip duplicate events in memory.
```

What was wrong:

- Plain string comparison can leak timing information.
- In-memory duplicate tracking is not durable across restarts or multiple server instances.
- Payment providers retry webhooks, so duplicate delivery is normal and must be handled safely.

What I used instead:

- `crypto.timingSafeEqual` for secret comparison.
- A database unique constraint/index on `payment_events.provider_event_id`.
- `ON CONFLICT DO NOTHING` style deduplication behavior.
- Idempotent duplicate responses: `{ accepted: true, duplicate: true }`.

## 4. Validation strategy

I verified AI-generated code with a mix of tests, code review, and targeted local commands.

### Backend validation

- Ran the full backend Jest suite:

```
npm test --prefix backend
```

- Added and ran Supertest integration coverage:

```
npm test --prefix backend -- --runTestsByPath src/app.integration.spec.js
```

- Verified service-level behavior for:
  - transactional order creation
  - stock locking
  - duplicate product aggregation
  - rollback on insufficient stock
  - payment idempotency cache behavior
  - order locking before charge
  - webhook authentication and deduplication

### Frontend validation

- Ran TypeScript lint/type checking:

```
npm run lint --prefix frontend
```

- Added and ran frontend tests:

```
npm run test --prefix frontend
```

- Verified frontend behavior for:
  - API query encoding
  - backend error propagation
  - `Idempotency-Key` payment header
  - cart quantity stock cap
  - cart total calculation
  - cart item removal

### Manual/code-review validation

- Reviewed route boundaries to make sure admin operations require backend authorization, not only frontend UI restrictions.
- Reviewed money-sensitive flows to make sure the backend computes totals instead of trusting client totals.
- Reviewed payment paths to make sure duplicate clicks/retries cannot become duplicate charges.
- Reviewed webhook paths to make sure forged or repeated provider events are handled safely.
- Reviewed frontend rendering paths to make sure product descriptions are sanitized before rich HTML rendering.

## 5. What you did NOT delegate

I used AI to accelerate review, implementation, and test writing, but I did not fully delegate the following decisions.

### Money handling

I did not trust client-provided totals or frontend calculations for final order amounts. The backend recomputes totals from locked product rows because money-sensitive values must be controlled server-side. I also noted that a production system should consider integer cents or a decimal library to avoid floating-point edge cases.

### Authentication / authorization

I did not rely on hiding admin UI in the frontend. Admin authorization had to exist on the backend because anyone can call HTTP endpoints directly. For this assessment, I kept the simple bearer-token `ADMIN_TOKEN` model, but I would replace it with real authentication and role-based authorization in production.

### Concurrency and locking

I did not rely on AI's high-level statement that transactions are enough. I checked that the code locks product rows during checkout, locks orders during payment, uses deterministic product locking order to reduce deadlock risk, and rolls back on failure.

### Payment idempotency

I did not trust frontend button disabling as the real double-charge fix. The backend needed idempotency keys, Redis/in-progress handling, order row locking, status checks, and a durable uniqueness constraint on payment idempotency keys.

### Webhook security

I did not trust unauthenticated webhook requests or in-memory duplicate detection. Webhooks are external server-to-server inputs, so the backend must authenticate them and deduplicate them durably.

### Rendering untrusted input

I did not treat `dangerouslySetInnerHTML` as safe by default. Product descriptions can contain rich HTML only after sanitization with DOMPurify. For production, I would still consider server-side sanitization or stricter content modeling.
