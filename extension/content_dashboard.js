// Content script for MathAcademy dashboard pages.
// Captures the moment a user clicks Start on a lesson and sends the details
// (topic id, name, xp, start time) to the background script.

const SESSION_KEY = "maTracker.lastStart";
const seenButtons = new WeakSet();

function textToNumber(text) {
  if (!text) return null;
  const match = text.replace(/\s+/g, "").match(/(\d+)/);
  return match ? Number(match[1]) : null;
}

function parseTaskInfo(button) {
  const taskEl = button.closest('[id^="task-"]');
  const idMatch = button.id?.match(/taskStartButton-(\d+)/);
  const taskId = idMatch ? idMatch[1] : null;
  const href = button.getAttribute("href") || "";
  const topicMatch = href.match(/topics\/(\d+)/);
  const topicId = topicMatch ? topicMatch[1] : null;

  const nameEl = taskEl?.querySelector(`#taskName-${taskId}`) || taskEl?.querySelector(".taskNameUnlocked");
  const xpEl = taskEl?.querySelector(".taskPointsUnlocked");

  return {
    taskId,
    topicId,
    topicName: nameEl?.textContent?.trim() || "",
    xpPossible: textToNumber(xpEl?.textContent),
    taskUrl: href || window.location.href
  };
}

function parseCourseInfo() {
  const nameEl = document.querySelector("#courseNameLink") || document.querySelector("#courseName");
  const progressEl =
    document.querySelector("#coursePercentComplete") || document.querySelector("#courseProgress");

  const courseName = nameEl?.textContent?.trim() || "";
  const courseProgress = progressEl?.textContent?.trim().replace(/\s+/g, " ") || "";

  return { courseName, courseProgress };
}

function rememberLocally(data) {
  try {
    window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(data));
  } catch (err) {
    console.debug("Unable to write sessionStorage", err);
  }
}

function sendStartEvent(data) {
  chrome.runtime.sendMessage(
    {
      type: "topic-start",
      payload: data
    },
    () => {
      if (chrome.runtime.lastError) {
        console.debug("start message error", chrome.runtime.lastError.message);
      }
    }
  );
}

function handleStartClick(event) {
  const button = event.currentTarget;
  const info = parseTaskInfo(button);
  const course = parseCourseInfo();
  const startPayload = { ...info, ...course, startTime: Date.now() };
  console.debug("start topic click", startPayload);
  rememberLocally(startPayload);
  sendStartEvent(startPayload);
}

function wireButtons() {
  const container = document.getElementById("incompleteTasks");
  if (!container) return;

  const buttons = container.querySelectorAll(".taskStartButton");
  buttons.forEach(btn => {
    if (seenButtons.has(btn)) return;
    seenButtons.add(btn);
    btn.addEventListener("click", handleStartClick, { capture: true });
  });
}

// Watch for dashboard updates (MathAcademy loads tasks dynamically)
const observer = new MutationObserver(wireButtons);
observer.observe(document.documentElement, { childList: true, subtree: true });
wireButtons();

