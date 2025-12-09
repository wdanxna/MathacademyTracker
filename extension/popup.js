function setStatus(message, isError = false) {
  const el = document.getElementById("status");
  el.textContent = message;
  el.style.color = isError ? "red" : "green";
}

function refreshInfo() {
  chrome.runtime.sendMessage({ type: "options-get-sheet" }, response => {
    if (!response?.ok) {
      document.getElementById("sheetInfo").textContent = "Not connected yet.";
      setStatus(response?.error || "");
      return;
    }
    const text = response.sheetId
      ? `Sheet ID: ${response.sheetId}${response.sheetInitialized ? " (ready)" : ""}`
      : "No sheet selected yet.";
    document.getElementById("sheetInfo").textContent = text;
    setStatus("");
  });
}

function createSheet() {
  setStatus("Creating sheet...");
  chrome.runtime.sendMessage({ type: "options-create-sheet" }, response => {
    if (!response?.ok) {
      setStatus(response?.error || "Unable to create sheet.", true);
      return;
    }
    setStatus("Created and saved sheet.");
    refreshInfo();
  });
}

document.getElementById("createSheet").addEventListener("click", createSheet);
document.getElementById("openOptions").addEventListener("click", () => chrome.runtime.openOptionsPage());
document.addEventListener("DOMContentLoaded", refreshInfo);

