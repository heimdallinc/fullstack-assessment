# AI_NOTES

## 1. Tools Used
- ChatGPT (OpenAI)
- VS Code (manual debugging + testing)
- Git for version control

---

## 2. Prompt Journal

### Prompt 1
"Refactor this React polling component that keeps fetching infinitely"

**Result:**
Model suggested setInterval cleanup fixes.

**What I kept:**
- idea of lifecycle-safe polling
- interval cleanup logic

**What I rejected:**
- naive interval-only solution without race condition handling

---

### Prompt 2
"Why does my React useEffect polling keep running infinitely?"

**Result:**
Explanation included StrictMode double execution and interval duplication.

**What I kept:**
- StrictMode explanation
- duplicate effect execution insight

---

### Prompt 3
"Convert polling system into production-safe approach"

**Result:**
Suggested setTimeout recursive polling pattern.

**What I kept:**
- recursive polling design
- cancellation strategy using refs

---

### Prompt 4
"Explain React concurrency issues with polling and API calls"

**Result:**
Discussed stale closures and overlapping async calls.

**What I kept:**
- race condition explanation
- stale state update risk

---

## 3. AI Got It Wrong

### Example
The model initially suggested:

> "Using setInterval with clearInterval inside useEffect is sufficient for safe polling."

**Why this is wrong:**
- It ignores request overlap risk async calls can stack
- It does not prevent race conditions
- It does not fully address React StrictMode duplication issues

**How I detected it:**
- Observed multiple overlapping fetch calls in DevTools
- Noticed inconsistent state updates during fast polling cycles

**Fix applied:**
- Replaced interval-based polling with controlled lifecycle approach (timeout pattern)
- Added mounted ref guards

---

## 4. Validation Strategy

- Tested in React StrictMode (to reproduce duplicate effects)
- Monitored Network tab for overlapping requests
- Verified cleanup on route change/unmount
- Checked state consistency across rapid updates
- Manual walkthrough of lifecycle behavior

---

## 5. What I Did NOT Delegate to AI

### 5.1 Final polling design decision
I chose the final polling structure manually because:
- It affects concurrency safety
- It impacts production performance and reliability

---

### 5.2 HTML structure corrections
I manually corrected table semantics because:
- AI suggestions often ignore HTML validity constraints

---

### 5.3 Security judgment
I manually evaluated:
- where state updates could become unsafe
- lifecycle edge cases in React StrictMode

---

## 6. Summary

AI was used for:
- debugging guidance
- pattern suggestions
- explaining React lifecycle behavior

But final implementation decisions were made manually for:
- concurrency safety
- correctness under React lifecycle rules
- production readiness