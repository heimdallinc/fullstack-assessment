# AI_NOTES.md## 1.

Tools used
- ChatGPT (GPT-5 reasoning model)
- VS Code
- Node.js debugger
- Postman for API testing

## 2. Prompt journal

### Prompt 1
Why am I getting "relation orders does not exist" even though schema.sql has the table defined?

- Produced explanation about migration execution issues and multi-statement SQL handling.

- I used the diagnosis but validated by inspecting pg execution behavior manually.

### Prompt 2

Fix this migration script so it runs schema.sql safely in PostgreSQL using node pg.

- Suggested single query execution.

- I rejected the naive version and implemented statement splitting + transaction wrapping.

### Prompt 3

Make payment idempotency safe using Redis in a Node.js service.

- Provided basic caching approach.

- I extended it to include TTL handling and full response caching instead of partial values.

### Prompt 4
Frontend missing Idempotency-Key header error fix
- Suggested adding header with static string.

- I rejected this and implemented crypto.randomUUID() per request for correctness.

## 3. AI got it wrong
Suggested: "Use a static Idempotency-Key like '12345' for all payment requests"
This is incorrect because it defeats idempotency by causing all requests to collide.

- I detected the issue by reasoning about retry behavior and duplicate charge risk.

- Replaced it with:  - `crypto.randomUUID()` per transaction attempt

## 4. Validation strategy

- Ran full migration + seed cycle multiple times- Tested order creation under repeated requests

- Verified payment endpoint behavior using Postman- Simulated duplicate webhook events

- Reviewed SQL execution manually in PostgreSQL- Checked frontend network requests in browser devtools

## 5. What you did NOT delegate

- Transaction design for order creation and stock decrement 

- Idempotency key strategy design (frontend vs backend responsibility)

- SQL injection mitigation decisions

- Error handling architecture across 
servicesThese were kept manual because they directly affect:

- money correctness

- data integrity

- concurrency safety

- security boundariesAI

 suggestions were used only for scaffolding and debugging assistance, not for final architectural decisions.