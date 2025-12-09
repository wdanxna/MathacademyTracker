// Background service worker for the MathAcademy Activity Tracker extension.
// Handles auth with Google, receives events from content scripts, and writes
// rows to Google Sheets.

const STORAGE_KEYS = {
  activeTopic: "maTracker.activeTopic",
  sheetId: "maTracker.sheetId",
  sheetInitialized: "maTracker.sheetInitialized"
};

const SHEET_TITLE_BASE = "MathAcademy Activity Log";
const LOG_SHEET_NAME = "Log";

const HEADER_ROW = [
  "Started At (UTC)",
  "Completed At (UTC)",
  "Topic ID",
  "Topic Name",
  "Course Name",
  "Course Progress",
  "XP Total",
  "XP Earned",
  "Minutes Spent",
  "Task URL"
];

function getFromStorage(keys) {
  return new Promise(resolve => chrome.storage.local.get(keys, resolve));
}

function setInStorage(values) {
  return new Promise(resolve => chrome.storage.local.set(values, resolve));
}

function removeFromStorage(keys) {
  return new Promise(resolve => chrome.storage.local.remove(keys, resolve));
}

function parseHashParams(url) {
  try {
    const hash = new URL(url).hash.replace(/^#/, "");
    return Object.fromEntries(new URLSearchParams(hash));
  } catch (_e) {
    return {};
  }
}

async function launchWebAuthFlowFallback() {
  const manifest = chrome.runtime.getManifest();
  const clientId = manifest.oauth2?.client_id;
  const scopes = manifest.oauth2?.scopes || [];
  if (!clientId || scopes.length === 0) {
    throw new Error("OAuth client or scopes missing in manifest");
  }

  const redirectUri = chrome.identity.getRedirectURL();
  const authUrl = new URL("https://accounts.google.com/o/oauth2/auth");
  authUrl.searchParams.set("client_id", clientId);
  authUrl.searchParams.set("response_type", "token");
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("scope", scopes.join(" "));
  authUrl.searchParams.set("prompt", "consent");

  return new Promise((resolve, reject) => {
    chrome.identity.launchWebAuthFlow(
      { url: authUrl.toString(), interactive: true },
      redirectUrl => {
        if (chrome.runtime.lastError || !redirectUrl) {
          reject(new Error(chrome.runtime.lastError?.message || "Auth flow failed"));
          return;
        }
        const params = parseHashParams(redirectUrl);
        const token = params.access_token;
        if (!token) {
          reject(new Error("No access_token returned from auth flow"));
        } else {
          resolve(token);
        }
      }
    );
  });
}

async function getAuthToken(interactive = true) {
  const hasGetAuthToken = Boolean(chrome.identity?.getAuthToken);

  if (hasGetAuthToken) {
    try {
      return await new Promise((resolve, reject) => {
        chrome.identity.getAuthToken({ interactive }, token => {
          if (chrome.runtime.lastError || !token) {
            reject(new Error(chrome.runtime.lastError?.message || "No auth token"));
          } else {
            resolve(token);
          }
        });
      });
    } catch (err) {
      if (!interactive) throw err;
      // Fall through to launchWebAuthFlow on failure.
    }
  }

  if (!interactive) {
    throw new Error("Non-interactive auth not available in this browser");
  }

  return launchWebAuthFlowFallback();
}

function clearCachedToken(token) {
  return new Promise(resolve => {
    chrome.identity.removeCachedAuthToken({ token }, () => resolve());
  });
}

function captureVisibleTab(windowId) {
  return new Promise((resolve, reject) => {
    chrome.tabs.captureVisibleTab(windowId, { format: "png" }, dataUrl => {
      if (chrome.runtime.lastError || !dataUrl) {
        reject(new Error(chrome.runtime.lastError?.message || "Unable to capture tab"));
      } else {
        resolve(dataUrl);
      }
    });
  });
}

function downloadImage(dataUrl, filename) {
  return new Promise((resolve, reject) => {
    chrome.downloads.download(
      { url: dataUrl, filename, saveAs: false },
      downloadId => {
        if (chrome.runtime.lastError || !downloadId) {
          reject(new Error(chrome.runtime.lastError?.message || "Download failed"));
        } else {
          resolve(downloadId);
        }
      }
    );
  });
}

function dbgAttach(tabId) {
  return new Promise((resolve, reject) => {
    chrome.debugger.attach({ tabId }, "1.3", () => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve();
      }
    });
  });
}

function dbgDetach(tabId) {
  return new Promise(resolve => {
    chrome.debugger.detach({ tabId }, () => resolve());
  });
}

function dbgSend(tabId, method, params = {}) {
  return new Promise((resolve, reject) => {
    chrome.debugger.sendCommand({ tabId }, method, params, result => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(result);
      }
    });
  });
}

async function captureNodeScreenshot(tabId, selector) {
  if (!selector) throw new Error("Missing selector for capture");

  await dbgAttach(tabId);
  await new Promise(resolve => setTimeout(resolve, 1000));
  try {
    await dbgSend(tabId, "Page.enable");
    await dbgSend(tabId, "DOM.enable");

    const { root } = await dbgSend(tabId, "DOM.getDocument", { depth: -1 });
    const { nodeId } = await dbgSend(tabId, "DOM.querySelector", {
      nodeId: root.nodeId,
      selector
    });
    if (!nodeId) throw new Error("Node not found for selector: " + selector);

    const box = await dbgSend(tabId, "DOM.getBoxModel", { nodeId });
    if (!box?.model?.content) throw new Error("Box model not available");

    // const xs = [box.model.content[0], box.model.content[2], box.model.content[4], box.model.content[6]];
    // const ys = [box.model.content[1], box.model.content[3], box.model.content[5], box.model.content[7]];
    // const minX = Math.min(...xs);
    // const maxX = Math.max(...xs);
    // const minY = Math.min(...ys);
    // const maxY = Math.max(...ys);

    const contentBox = box.model.content;
    const warningBannerOffset = 50;
    // Extract necessary coordinates:
    // CDP Viewport clip requires x, y, width, height, and scale.
    const x = contentBox[0]; // x coordinate of top-left corner
    const y = contentBox[1] + warningBannerOffset; // y coordinate of top-left corner
    const width = contentBox[2] - contentBox[0]; // width
    const height = contentBox[5] - contentBox[1]; // height

    const clip = {
      x: x,
      y: y,
      width: width,
      height: height,
      scale: 1
    };

    const shot = await dbgSend(tabId, "Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: true,
      fromSurface: true,
      clip
    });
    if (!shot?.data) throw new Error("No screenshot data");
    return `data:image/png;base64,${shot.data}`;
  } finally {
    await dbgDetach(tabId);
  }
}

async function sheetsFetch(token, url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });

  if (response.status === 401) {
    await clearCachedToken(token);
    const refreshed = await getAuthToken(true);
    return sheetsFetch(refreshed, url, options);
  }

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Sheets API failed (${response.status}): ${text}`);
  }

  if (response.status === 204) {
    return null;
  }

  return response.json();
}

function buildSheetTitle(courseName) {
  if (!courseName) return SHEET_TITLE_BASE;
  return `${SHEET_TITLE_BASE} - ${courseName}`;
}

async function createSpreadsheet(token, courseName) {
  const body = {
    properties: { title: buildSheetTitle(courseName) },
    sheets: [{ properties: { title: LOG_SHEET_NAME } }]
  };

  const data = await sheetsFetch(
    token,
    "https://sheets.googleapis.com/v4/spreadsheets",
    { method: "POST", body: JSON.stringify(body) }
  );

  return data?.spreadsheetId;
}

async function appendValues(token, sheetId, range, rows) {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${encodeURIComponent(
    range
  )}:append?valueInputOption=USER_ENTERED`;

  await sheetsFetch(token, url, {
    method: "POST",
    body: JSON.stringify({ values: rows })
  });
}

async function ensureSheetReady(token, courseName) {
  const { [STORAGE_KEYS.sheetId]: storedId, [STORAGE_KEYS.sheetInitialized]: initialized } =
    await getFromStorage([STORAGE_KEYS.sheetId, STORAGE_KEYS.sheetInitialized]);

  let sheetId = storedId;
  if (!sheetId) {
    sheetId = await createSpreadsheet(token, courseName);
    await setInStorage({ [STORAGE_KEYS.sheetId]: sheetId, [STORAGE_KEYS.sheetInitialized]: false });
  }

  if (!initialized) {
    await appendValues(token, sheetId, `${LOG_SHEET_NAME}!A1:J1`, [HEADER_ROW]);
    await setInStorage({ [STORAGE_KEYS.sheetInitialized]: true });
  }

  return sheetId;
}

async function handleTopicStart(payload) {
  const record = {
    ...payload,
    startTime: payload.startTime ?? Date.now()
  };

  await setInStorage({ [STORAGE_KEYS.activeTopic]: record });
  return { ok: true, recorded: record };
}

function minutesBetween(start, end) {
  const ms = Math.max(0, end - start);
  return Math.round((ms / 60000) * 100) / 100;
}

function buildLogRow(data) {
  const start = data.startTime ?? Date.now();
  const end = data.completedAt ?? Date.now();

  return [
    new Date(start).toISOString(),
    new Date(end).toISOString(),
    data.topicId ?? "",
    data.topicName ?? "",
    data.courseName ?? "",
    data.courseProgress ?? "",
    data.xpPossible ?? "",
    data.xpEarned ?? "",
    minutesBetween(start, end),
    data.taskUrl ?? ""
  ];
}

async function handleTopicComplete(payload) {
  const now = Date.now();
  const stored = (await getFromStorage([STORAGE_KEYS.activeTopic]))[STORAGE_KEYS.activeTopic];

  const combined = {
    ...(stored || {}),
    ...(payload || {}),
    startTime: stored?.startTime ?? payload?.startTime ?? now,
    completedAt: payload?.completedAt ?? now
  };

  const token = await getAuthToken(true);
  const sheetId = await ensureSheetReady(token, combined.courseName);
  const row = buildLogRow(combined);
  await appendValues(token, sheetId, `${LOG_SHEET_NAME}!A:J`, [row]);

  await removeFromStorage([STORAGE_KEYS.activeTopic]);
  return { ok: true, sheetId, row };
}

async function handleSaveSheetId(sheetId) {
  await setInStorage({
    [STORAGE_KEYS.sheetId]: sheetId,
    [STORAGE_KEYS.sheetInitialized]: false
  });
  return { ok: true, sheetId };
}

async function handleCreateSheet() {
  const token = await getAuthToken(true);
  const sheetId = await createSpreadsheet(token);
  await setInStorage({
    [STORAGE_KEYS.sheetId]: sheetId,
    [STORAGE_KEYS.sheetInitialized]: false
  });
  return { ok: true, sheetId };
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.set({ [STORAGE_KEYS.sheetInitialized]: false });
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    switch (message?.type) {
      case "topic-start":
        sendResponse(await handleTopicStart(message.payload || {}));
        return;
      case "topic-complete":
        sendResponse(await handleTopicComplete(message.payload || {}));
        return;
      case "capture-step-node": {
        if (!_sender?.tab?.id) throw new Error("No tab for capture");
        const { selector } = message;
        const dataUrl = await captureNodeScreenshot(_sender.tab.id, selector);
        sendResponse({ ok: true, dataUrl });
        return;
      }
      case "capture-step": {
        const windowId = _sender?.tab?.windowId;
        const dataUrl = await captureVisibleTab(windowId);
        sendResponse({ ok: true, dataUrl });
        return;
      }
      case "download-image": {
        await downloadImage(message.dataUrl, message.filename || "screenshot.png");
        sendResponse({ ok: true });
        return;
      }
      case "options-save-sheet":
        sendResponse(await handleSaveSheetId(message.sheetId));
        return;
      case "options-create-sheet":
        sendResponse(await handleCreateSheet());
        return;
      case "options-get-sheet": {
        const stored = await getFromStorage([
          STORAGE_KEYS.sheetId,
          STORAGE_KEYS.sheetInitialized
        ]);
        sendResponse({
          ok: true,
          sheetId: stored[STORAGE_KEYS.sheetId] || "",
          sheetInitialized: Boolean(stored[STORAGE_KEYS.sheetInitialized])
        });
        return;
      }
      default:
        sendResponse({ ok: false, error: "Unknown message type" });
    }
  })().catch(error => {
    console.error("Background handler error", error);
    sendResponse({ ok: false, error: error.message });
  });

  return true;
});

