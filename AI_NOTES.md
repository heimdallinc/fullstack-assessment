# AI Usage Notes

## Tools Used
* Gemini 3.1 Pro.

## Prompt Journal

1. **Prompt:** *"Review the createOrder loop in ordersService.js. Are there any performance bottlenecks with how it iterates through the items?"*
   - **Result:** The AI identified the N+1 query issue and suggested moving reads/writes outside the loop.
   - **Action:** I kept the conceptual shift to bulk processing but rejected the AI's naive Javascript array-mapping approach. I manually wrote the `bulkDecrementStock` function using PostgreSQL's `UNNEST` to ensure atomicity.

2. **Prompt:** *"How can I safely mitigate floating-point math errors for the totalAmount calculation in Node.js without changing the Postgres schema?"*
   - **Result:** The AI suggested heavy libraries like `decimal.js`.
   - **Action:** I rejected the library suggestion to keep the dependency footprint small. I opted for manual integer-conversion (multiplying by 100) to keep the logic lightweight.

3. **Prompt:** *"Look at ProductDetailPage.tsx. Is there a security issue with how the description is rendered?"*
   - **Result:** The AI correctly flagged the XSS risk in `dangerouslySetInnerHTML`.
   - **Action:** I accepted the suggestion to use `dompurify` as it is the industry-standard approach for sanitization in React.

## AI Got It Wrong
When tackling the duplicate webhook issue, the AI suggested this logic:
> "To prevent duplicate webhooks, check if the event exists in the database first:
> `const existingEvent = await paymentsRepository.findWebhook(providerEventId);`
> `if (existingEvent) return { status: 'ignored' };`"

**Correction:** I caught this as a TOCTOU (Time-of-Check to Time-of-Use) race condition. If two identical webhooks hit at the same millisecond, they would both pass the check. I corrected this by abandoning the "check-then-act" logic and implemented a `UNIQUE` constraint on the database schema, allowing the database to natively reject the duplicate transaction.

## Validation Strategy
I did not treat AI code as "final." I validated all backend fixes by writing custom integration tests using `Promise.all` to simulate high-concurrency race conditions. For frontend fixes, I used React Testing Library to verify that UI components correctly entered "loading/disabled" states.

## What I Did NOT Delegate
1. **Concurrency Control:** I manually defined the `FOR UPDATE` locking strategy in PostgreSQL. AI often defaults to procedural `await` loops, which are insufficient for distributed stock management.
2. **Auth Boundaries:** I manually audited the route-level middleware. I did not trust the AI to identify all unprotected endpoints, so I performed a manual trace of every `/admin` and `/orders` route to ensure `ADMIN_TOKEN` verification was active.
3. **Money Handling:** I manually stripped the `totalAmount` calculation from the frontend payload to ensure the backend remains the sole source of truth for pricing.