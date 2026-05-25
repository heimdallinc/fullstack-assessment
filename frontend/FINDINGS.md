# FINDINGS

## 1. Issues Found

### 1.1 Frontend polling caused uncontrolled repeated API requests
- Order detail page used `setInterval` polling without strict lifecycle control.
- In React 18 StrictMode, this caused duplicate intervals in development.
- Risk of overlapping requests and stale state updates.

---

### 1.2 Missing interval cleanup safety
- Interval was not fully guarded against multiple initializations.
- Cleanup logic depended on state timing instead of explicit control flow.

---

### 1.3 Potential race conditions in async updates
- Multiple `getOrder` requests could resolve out of order.
- This could lead to older responses overwriting newer order state.

---

### 1.4 Inconsistent table semantics (UI issue)
- Some table layouts wrapped `<td>` elements inside `<Link>`, which breaks HTML semantics and can cause rendering inconsistencies.

---

### 1.5 Cart state persistence ambiguity
- Cart behavior was unclear between session-only vs persisted state.
- Risk of unexpected persistence depending on environment or future enhancements.

---

## 2. Why These Issues Happen

- React effects re-run in development StrictMode, duplicating side effects.
- `setInterval` does not wait for async completion, causing overlap.
- Lack of explicit control over polling lifecycle.
- Mixing semantic HTML (`table`) with layout-based navigation (`Link`) introduces invalid DOM structures.
- Frontend state was managed locally without clear persistence rules.

---

## 3. Fixes Applied

### 3.1 Replaced unsafe polling with controlled lifecycle logic
- Introduced safer polling strategy using controlled timeout-based execution.
- Ensured only one active polling loop exists at any time.

---

### 3.2 Added strict cleanup guards
- Used `useRef` flags to prevent state updates after unmount.
- Ensured intervals/timeouts are cleared on cleanup.

---

### 3.3 Prevented race conditions
- Ensured only latest request updates state.
- Avoided overlapping async calls in polling loop.

---

### 3.4 Corrected HTML structure
- Removed invalid `<Link>` wrapping `<td>`.
- Ensured semantic table structure is preserved.

---

## 4. Why the Fix is Safe

- Prevents duplicate polling loops in StrictMode.
- Eliminates overlapping API requests.
- Ensures state updates only occur on mounted components.
- Maintains deterministic order update flow.
- Reduces risk of stale UI state.

---

## 5. Trade-offs Remaining

- Polling still introduces network overhead compared to WebSockets or server-sent events.
- Timeout-based polling adds slight latency depending on interval timing.
- No global caching layer (e.g. React Query) was introduced, which could further optimize data fetching.
- Manual state management is more verbose than declarative data-fetching solutions.

---

## 6. Conclusion

The main improvements focused on:
- stabilizing async behavior
- preventing memory leaks
- ensuring UI correctness under React lifecycle rules

Further improvements could include migrating polling logic to React Query or WebSockets for production-grade scalability.