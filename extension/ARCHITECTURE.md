# MathAcademy Activity Tracker — Architecture & Rationale

This extension watches MathAcademy dashboard and lesson pages, detects when a topic is started and completed, and logs that activity to a Google Sheet. Below is a first-principles, beginner-friendly explanation of what runs where, what data is captured, and why the design choices were made.

---

## Goals (what we need to achieve)
1) Detect when the user starts a topic (from the dashboard Start button).
2) Detect when the user finishes the topic (final screen / Continue button in the lesson).
3) Capture: topic ID, topic name, XP possible, XP earned, start time, end time, minutes spent, and the task URL.
4) Persist the activity as rows in Google Sheets (user owns the data).
5) Keep the UX simple: minimal prompts, work even if the page refreshes, and degrade gracefully if permissions fail.

---

## High-level architecture (who does what)
- **Manifest (manifest.json)**  
  Declares the extension as MV3, defines which scripts run on which pages, and configures Google OAuth scope (`identity` + Sheets API).

- **Background service worker (background.js)**  
  Runs in its own context (not in the page). Responsibilities:  
  - Perform Google OAuth (`chrome.identity.getAuthToken`).  
  - Create a spreadsheet if none is set, seed the header row, and append log rows.  
  - Maintain lightweight state in `chrome.storage.local` (active topic, sheet ID, initialized flag).  
  - Receive messages from content scripts and options/popup to coordinate.

- **Content script on dashboard (content_dashboard.js)**  
  Runs inside MathAcademy dashboard pages. Listens for Start button clicks inside `#incompleteTasks`, extracts task metadata (IDs, name, XP, link), records the start time, caches it in `sessionStorage`, and notifies the background script.

- **Content script on lessons (content_lesson.js)**  
  Runs inside lesson pages. Restores the cached start info (or creates a fallback if user landed directly), watches for lesson completion (`#finalScreen` becoming visible or Continue button clicked), parses awarded XP, and notifies background with completion data.

- **Options page (options.html/js)**  
  Lets the user paste a Spreadsheet ID or auto-create one via background. Shows simple status feedback.

- **Popup (popup.html/js)**  
  Quick view of the current sheet status and a shortcut to create a sheet or open options.

**Why split this way?**  
Page DOM access must happen from content scripts; Google auth and Sheets calls must happen off-page (background) for security and permission reasons. Options/popup give the user explicit control over which sheet is used.

---

## Page model & selectors (how we read MathAcademy)
- **Dashboard**  
  - Tasks live under `#incompleteTasks`.  
  - Each Start button has id `taskStartButton-<taskId>` and class `.taskStartButton`.  
  - XP appears in `.taskPointsUnlocked` (text like "7 XP").  
  - Topic name appears in `#taskName-<taskId>` or `.taskNameUnlocked`.  
  - Task link contains `/tasks/<taskId>/topics/<topicId>/lesson`.
  - We bind click handlers to `.taskStartButton` and use a `MutationObserver` to catch dynamically loaded tasks.

- **Lesson**  
  - Steps container: `#steps`.  
  - Completion UI: `#finalScreen` with message `#finalScreen-pointsMessage` and Continue button `#finalScreen-doneButton`.  
  - We watch for the final screen to appear (style change) and also intercept the Continue button click.
  - XP parsing: we read numbers from the points message; `<b>` typically holds the “XP possible” value. If formatting changes, we still try to extract the first and last numbers as earned/possible.

**Why these selectors?**  
They come directly from the provided sample pages. They are stable, specific to the app’s UI, and avoid brittle text-based matching.

---

## Data we capture (shape and rationale)
Stored per topic run as a row in Sheets:
- Started At (UTC) — precise start time for later duration math.
- Completed At (UTC) — completion time.
- Topic ID — stable identifier across sessions.
- Topic Name — human-friendly context.
- XP Possible — to know the max reward.
- XP Earned — to see if bonuses were lost.
- Minutes Spent — computed from start/end (rounded to 2 decimals).
- Task URL — trace back to the exact lesson run.

**Why UTC timestamps?**  
UTC avoids time zone ambiguity and keeps logs consistent across locations and exports.

---

## Storage choices
- **sessionStorage (page-local):**  
  Used by content scripts to remember the “start” payload between dashboard and lesson navigation within the same browser tab. It survives navigation but not a full browser restart—good enough for short-lived lesson sessions and avoids leaking across tabs.

**Why not chrome.storage for the start blob?**  
`sessionStorage` is immediate and scoped to the tab; it avoids cross-tab contamination if the user opens multiple lessons at once.

---

## Message flow (step-by-step)
1) **User clicks Start on dashboard**  
   - Dashboard script extracts metadata, stamps `startTime = Date.now()`, saves to `sessionStorage`, and sends `{ type: "topic-start", payload }` to background.  
   - Background caches it as `maTracker.activeTopic` in `chrome.storage.local`.

2) **User works through lesson**  
   - Lesson script restores the start info from `sessionStorage` (or creates a fallback with URL/Title).  
   - It watches for `#finalScreen` visibility or Continue button click.

3) **Completion detected**  
   - Lesson script parses XP messages, stamps `completedAt`, and sends `{ type: "topic-complete", payload }`.  
   - Background merges with stored start data, computes minutes spent, ensures a sheet exists (creates + writes header if first time), and appends one row to `Log`.
   - Background clears `maTracker.activeTopic` to avoid double-logging.

4) **Options/Popup**  
   - Options can set a sheet ID explicitly or request background to create one.  
   - Popup mirrors status and offers quick “create sheet” and “open settings” actions.

---

## Google Sheets integration (why and how)
- **Why Google Sheets?** User owns the data, easy to view/export, no separate backend needed.
- **OAuth scope:** `https://www.googleapis.com/auth/spreadsheets` via `chrome.identity`.  
- **Why background handles it:** Tokens must be requested off-page; background is the trusted MV3 surface for network calls.
- **Sheet creation:** Background creates a spreadsheet titled “MathAcademy Activity Log” with a `Log` sheet and seeds a header row once.
- **Appending:** Uses the Sheets API `values.append` with `USER_ENTERED` so timestamps and numbers appear naturally.
- **Resilience:** If token is 401, background clears cached token and retries once.

---

## Failure handling & graceful degradation
- If auth fails (user declines or token missing), messages return `{ ok: false, error }`; UI surfaces errors in options/popup. Logging simply doesn’t happen until auth succeeds.
- If selectors change (e.g., MathAcademy markup differs), start or completion detection may miss; the code is centralized so selectors are easy to update.
- If the sheet ID is invalid, append will fail; user can re-save or create a new sheet in options/popup.
- If the lesson loads already completed (refresh on final screen), the lesson script logs completion immediately, so we don’t miss the session.

---

## Security & privacy considerations
- Data leaves the browser only for Google Sheets using the user’s account and consent. No third-party servers.  
- Minimal permissions: `host_permissions` for MathAcademy and Google APIs, `identity` for OAuth, and `storage` for local state.  
- No content beyond the listed fields is sent; we do not scrape answers or personal info.

---

## Why MV3 and this layout
- MV3 is required for new Chrome/Edge extensions. Background runs as a service worker; content scripts remain the way to access page DOM.  
- Splitting dashboard vs. lesson scripts keeps each focused and lighter, reducing DOM scanning overhead.  
- Options/popup are HTML/JS only—simple, predictable, and user-controllable.

---

## Extensibility (what’s easy to add later)
- Add a “status badge” showing current tracking state in the popup.
- Add retries/backoff for Sheets writes if network is flaky.
- Add per-row “was perfect?” flag if MathAcademy exposes an explicit bonus indicator beyond XP earned.
- Add a setting for a custom sheet name or additional columns.
- Add telemetry-free debug logging toggle for easier support.

---

## Testing checklist (manual)
1) Load unpacked extension, set OAuth client ID, reload.  
2) In options, create a new sheet; confirm ID appears.  
3) On dashboard, click Start on a task; check background logs no errors.  
4) Complete a lesson; confirm a new row appears with correct topic ID/name, XP possible/earned, timestamps, and minutes.  
5) Try opening two lessons in separate tabs to ensure each tracks independently (sessionStorage isolation).

---

## Key files (map)
- `manifest.json` — declares permissions, matches, and entry points.
- `background.js` — auth + Sheets + state machine for logging.
- `content_dashboard.js` — detect Start, capture metadata.
- `content_lesson.js` — detect completion, parse XP, send final log.
- `options.html/js` — user sets or creates sheet.
- `popup.html/js` — quick status and shortcuts.

