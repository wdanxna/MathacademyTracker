// Content script for MathAcademy lesson pages.
// Tracks the start time (fallback if coming from a direct link) and logs when
// the final screen appears or the Continue button is clicked.

const SESSION_KEY = "maTracker.lastStart";
let completionSent = false;
let hoverButton = null;
let currentStepEl = null;

function parseIdsFromUrl() {
  const match = window.location.pathname.match(/tasks\/(\d+)\/topics\/(\d+)/);
  return {
    taskId: match?.[1] || null,
    topicId: match?.[2] || null
  };
}

function sanitizeForFilename(text) {
  return (text || "")
    .trim()
    .replace(/\s+/g, "_")
    .replace(/[^a-zA-Z0-9._-]/g, "")
    .slice(0, 120);
}

function buildStepFilename(startData, ids, stepEl) {
  const topicName = startData?.topicName || "topic";
  const topicId = ids.topicId || "unknown";
  const stepName =
    stepEl?.querySelector(".stepName")?.textContent?.trim() || stepEl?.id || "step";

  const safeTopic = sanitizeForFilename(topicName);
  const safeStep = sanitizeForFilename(stepName);

  return `${safeTopic}-${topicId}-${safeStep}.png`;
}

function ensureStepPositioning(el) {
  const style = window.getComputedStyle(el);
  if (style.position === "static" || !style.position) {
    el.style.position = "relative";
  }
}

function createHoverButton() {
  const btn = document.createElement("div");
  btn.textContent = "📸";
  btn.style.position = "absolute";
  btn.style.top = "6px";
  btn.style.right = "6px";
  btn.style.background = "rgba(0,0,0,0.6)";
  btn.style.color = "white";
  btn.style.borderRadius = "4px";
  btn.style.padding = "4px 6px";
  btn.style.fontSize = "14px";
  btn.style.cursor = "pointer";
  btn.style.zIndex = "9999";
  btn.style.userSelect = "none";
  btn.style.display = "none";
  return btn;
}

function inlineStylesRecursive(source, target) {
  const computed = window.getComputedStyle(source);
  for (const key of computed) {
    target.style.setProperty(key, computed.getPropertyValue(key), computed.getPropertyPriority(key));
  }
  const sourceChildren = Array.from(source.childNodes);
  const targetChildren = Array.from(target.childNodes);
  sourceChildren.forEach((child, idx) => {
    if (child.nodeType === Node.ELEMENT_NODE && targetChildren[idx]) {
      inlineStylesRecursive(child, targetChildren[idx]);
    }
  });
}

async function inlineImageSources(root) {
  const imgs = Array.from(root.querySelectorAll("img"));
  await Promise.all(
    imgs.map(async img => {
      // Replace all images with a tiny transparent pixel to avoid cross-origin taint.
      const transparentPixel =
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMB/axuG94AAAAASUVORK5CYII=";
      img.setAttribute("src", transparentPixel);
      img.setAttribute("crossorigin", "anonymous");
    })
  );
}

function stripExternalBackgrounds(root) {
  const all = root.querySelectorAll("*");
  all.forEach(node => {
    if (node.style) {
      node.style.backgroundImage = "none";
      node.style.background = "none";
    }
  });
}

function stripUnsafeElements(root) {
  const selectors = ["iframe", "video", "audio", "object", "embed", "canvas"];
  selectors.forEach(sel => {
    root.querySelectorAll(sel).forEach(el => el.remove());
  });

  // Remove external image links inside svg/image tags
  root.querySelectorAll("svg image").forEach(el => {
    el.removeAttribute("href");
    el.removeAttribute("xlink:href");
  });

  // Remove all SVGs to avoid external href/use taint (MathJax often embeds)
  root.querySelectorAll("svg").forEach(el => el.remove());

  // Remove style/link nodes that could re-introduce external references
  root.querySelectorAll("style,link[rel=stylesheet]").forEach(el => el.remove());
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function getStepRect(stepEl) {
  const rect = stepEl.getBoundingClientRect();
  return {
    left: rect.left + window.scrollX,
    top: rect.top + window.scrollY,
    width: rect.width,
    height: rect.height
  };
}

async function captureStepScreenshot(stepEl, startData, ids) {
  const filename = buildStepFilename(startData, ids, stepEl);
  const selector = stepEl?.id ? `#${stepEl.id}` : null;
  if (!selector) {
    console.debug("Step capture skipped: missing step id");
    return;
  }

  const response = await new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(
      { type: "capture-step-node", selector },
      resp => {
        if (chrome.runtime.lastError || !resp?.ok || !resp?.dataUrl) {
          reject(
            new Error(
              chrome.runtime.lastError?.message || resp?.error || "Capture request failed"
            )
          );
          return;
        }
        resolve(resp);
      }
    );
  });

  const dataUrl = response.dataUrl;

  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(
      { type: "download-image", dataUrl, filename },
      downloadResp => {
        if (chrome.runtime.lastError || !downloadResp?.ok) {
          reject(
            new Error(
              chrome.runtime.lastError?.message || downloadResp?.error || "Download failed"
            )
          );
        } else {
          resolve();
        }
      }
    );
  });
}

function wireHoverForSteps(startData, ids) {
  if (!hoverButton) {
    hoverButton = createHoverButton();
  }

  const stepsRoot = document.getElementById("steps");
  if (!stepsRoot) return;

  const steps = stepsRoot.querySelectorAll('[id^="step-"].step');
  steps.forEach(stepEl => {
    if (stepEl.dataset.maHoverWired) return;
    stepEl.dataset.maHoverWired = "1";
    ensureStepPositioning(stepEl);

    stepEl.addEventListener("mouseenter", () => {
      currentStepEl = stepEl;
      if (!hoverButton.isConnected) {
        stepEl.appendChild(hoverButton);
      }
      hoverButton.style.display = "block";
    });

    stepEl.addEventListener("mouseleave", () => {
      hoverButton.style.display = "none";
      currentStepEl = null;
    });
  });

  hoverButton.onclick = async event => {
    event.stopPropagation();
    if (!currentStepEl) return;
    hoverButton.style.display = "none";
    try {
      await captureStepScreenshot(currentStepEl, startData, ids);
    } catch (err) {
      console.debug("capture failed", err);
    }
  };
}

function observeSteps(startData, ids) {
  const observer = new MutationObserver(() => wireHoverForSteps(startData, ids));
  observer.observe(document.documentElement, { childList: true, subtree: true });
  wireHoverForSteps(startData, ids);
}

function readSessionStart(topicId, taskId) {
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (topicId && data.topicId && data.topicId !== topicId) return null;
    if (taskId && data.taskId && data.taskId !== taskId) return null;
    return data;
  } catch (err) {
    console.debug("Unable to read sessionStorage", err);
    return null;
  }
}

function rememberSessionStart(data) {
  try {
    window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(data));
  } catch (err) {
    console.debug("Unable to write sessionStorage", err);
  }
}

function sendStartToBackground(data) {
  chrome.runtime.sendMessage({ type: "topic-start", payload: data }, () => {
    if (chrome.runtime.lastError) {
      console.debug("start message error", chrome.runtime.lastError.message);
    }
  });
}

function ensureStartRecord(ids) {
  const existing = readSessionStart(ids.topicId, ids.taskId);
  if (existing) return existing;

  const fallback = {
    taskId: ids.taskId,
    topicId: ids.topicId,
    topicName: document.title || "",
    taskUrl: window.location.href,
    startTime: Date.now()
  };

  rememberSessionStart(fallback);
  sendStartToBackground(fallback);
  return fallback;
}

function parseAwardedXp(baseXpFromStart) {
  const pointsEl = document.getElementById("finalScreen-pointsMessage");
  const text = pointsEl?.textContent || "";
  const boldNumbers =
    pointsEl?.querySelectorAll("b")?.length
      ? Array.from(pointsEl.querySelectorAll("b"))
          .map(node => Number(node.textContent?.replace(/\D/g, "")))
          .filter(n => Number.isFinite(n))
      : [];

  // New real-site copy:
  // Perfect: "You've been awarded all of the task's <b>X</b> XP, plus a bonus of <b>3</b> XP..."
  // Mistake: "You've been awarded all of the task's <b>X</b> XP."
  const baseFromStart = Number.isFinite(baseXpFromStart) ? baseXpFromStart : null;

  if (boldNumbers.length >= 2) {
    const base = boldNumbers[0];
    const bonus = boldNumbers[1];
    const xpPossible = baseFromStart ?? base;
    const xpEarned = base + bonus;
    return { xpEarned, xpPossible };
  }
  if (boldNumbers.length === 1) {
    const n = boldNumbers[0];
    const xpPossible = baseFromStart ?? n;
    const xpEarned = n;
    return { xpEarned, xpPossible };
  }

  // Fallback: parse any numbers in text.
  const numbers = [...text.matchAll(/\d+/g)].map(match => Number(match[0]));
  const fallbackEarned = numbers[0] ?? null;
  const fallbackPossible = numbers.length > 1 ? numbers[numbers.length - 1] : numbers[0] ?? null;
  return {
    xpEarned: fallbackEarned,
    xpPossible: baseFromStart ?? fallbackPossible
  };
}

function sendCompletion(ids, startData) {
  if (completionSent) return;
  completionSent = true;

  const xpData = parseAwardedXp(startData?.xpPossible);
  const payload = {
    ...startData,
    ...ids,
    ...xpData,
    topicName: startData?.topicName || document.title || "",
    taskUrl: startData?.taskUrl || window.location.href,
    completedAt: Date.now()
  };

  chrome.runtime.sendMessage({ type: "topic-complete", payload }, () => {
    if (chrome.runtime.lastError) {
      console.debug("complete message error", chrome.runtime.lastError.message);
    }
  });
}

function finalScreenVisible() {
  const el = document.getElementById("finalScreen");
  if (!el) return false;
  const style = getComputedStyle(el);
  return style.display !== "none" && style.visibility !== "hidden";
}

function setupCompletionWatcher(ids, startData) {
  const doneButton = document.getElementById("finalScreen-doneButton");
  if (doneButton) {
    doneButton.addEventListener("click", () => sendCompletion(ids, startData), { capture: true });
  }

  const observer = new MutationObserver(() => {
    if (finalScreenVisible()) {
      sendCompletion(ids, startData);
    }
  });

  observer.observe(document.documentElement, {
    attributes: true,
    childList: true,
    subtree: true,
    attributeFilter: ["style", "class"]
  });

  // If the page loads already completed, log immediately.
  if (finalScreenVisible()) {
    sendCompletion(ids, startData);
  }
}

(() => {
  const ids = parseIdsFromUrl();
  const startData = ensureStartRecord(ids);
  setupCompletionWatcher(ids, startData);
  observeSteps(startData, ids);
})();

