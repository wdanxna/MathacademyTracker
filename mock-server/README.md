# Mock MathAcademy Server (for extension testing)

This is a lightweight test bed to exercise the extension without using the real MathAcademy site. It mimics the DOM structure the extension relies on:
- Dashboard with `#incompleteTasks`, `.taskStartButton`, `taskStartButton-<id>`, `taskName-<id>`, and `.taskPointsUnlocked`.
- Lesson page with `#steps`, `#finalScreen`, `#finalScreen-pointsMessage`, and `#finalScreen-doneButton`.

## Prereqs
- Node.js 18+ installed.

## Install
```bash
cd mock-server
npm install
```

## Run
```bash
npm start
```
Open http://localhost:3000/dashboard (root redirects there).

## What to test
1) On the dashboard, click a Start button. The extension should record start info (topic/task IDs, name, XP).  
2) On the lesson page, click **Finish perfectly** (all XP) or **Finish with a mistake** (reduced XP). This shows the `finalScreen` with the points message; the extension should log completion with XP earned vs possible.  
3) Click **Continue** to return to the dashboard; the extension should treat the lesson as done.

## Notes
- Tasks are defined in `server.js` (`tasks` array). Add/adjust XP or names as needed.  
- Lesson page has two buttons to simulate perfect vs imperfect runs, so you can test bonus/no-bonus cases quickly.  
- This server is intentionally minimal: no auth, no persistence, no assets. It only exercises the DOM hooks the extension needs.

