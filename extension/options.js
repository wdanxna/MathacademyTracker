function setStatus(message, isError = false) {
  const el = document.getElementById("status");
  el.textContent = message;
  el.style.color = isError ? "red" : "green";
}

function loadExisting() {
  chrome.runtime.sendMessage({ type: "options-get-sheet" }, response => {
    if (!response?.ok) {
      setStatus(response?.error || "Unable to load saved settings", true);
      return;
    }
    document.getElementById("sheetId").value = response.sheetId || "";
    setStatus("Sheet is connected and ready.");
  });
}

function saveSheetId() {
  const sheetId = document.getElementById("sheetId").value.trim();
  if (!sheetId) {
    setStatus("Please enter a Spreadsheet ID.", true);
    return;
  }

  chrome.runtime.sendMessage({ type: "options-save-sheet", sheetId }, response => {
    if (!response?.ok) {
      setStatus(response?.error || "Save failed.", true);
      return;
    }
    setStatus("Saved. The next log will use this sheet.");
  });
}

function createSheet() {
  setStatus("Creating a new sheet...", false);
  chrome.runtime.sendMessage({ type: "options-create-sheet" }, response => {
    if (!response?.ok) {
      setStatus(response?.error || "Unable to create sheet.", true);
      return;
    }
    document.getElementById("sheetId").value = response.sheetId;
    setStatus("New sheet created and saved.");
  });
}

function logout() {
  setStatus("Signing out...", false);
  chrome.runtime.sendMessage({ type: "options-logout" }, response => {
    if (!response?.ok) {
      setStatus(response?.error || "Logout failed.", true);
      return;
    }
    setStatus("Signed out and local tokens cleared.");
  });
}

document.getElementById("saveBtn").addEventListener("click", saveSheetId);
document.getElementById("createBtn").addEventListener("click", createSheet);
document.getElementById("logoutBtn").addEventListener("click", logout);
document.addEventListener("DOMContentLoaded", loadExisting);

