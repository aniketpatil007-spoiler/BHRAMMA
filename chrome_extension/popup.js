const titleElement = document.getElementById("page-title");
const urlElement = document.getElementById("page-url");
const selectionElement = document.getElementById("selection-preview");
const feedbackElement = document.getElementById("feedback");
const assistantUrlInput = document.getElementById("assistant-url");

let pageContext = null;
let activeTab = null;

function showFeedback(message) {
  feedbackElement.textContent = message;
}

function normalizeAssistantUrl(value) {
  const fallback = "http://localhost:3000";
  try {
    const parsed = new URL(value || fallback);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return fallback;
    return parsed.origin;
  } catch {
    return fallback;
  }
}

async function loadPageContext(includePageText = false) {
  showFeedback("");
  titleElement.textContent = "Reading this page…";
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) throw new Error("No active browser tab was found.");
    activeTab = tab;
    let response;
    try {
      response = await chrome.tabs.sendMessage(tab.id, { type: "BHRAMA_GET_PAGE_CONTEXT", includePageText });
    } catch {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] });
      response = await chrome.tabs.sendMessage(tab.id, { type: "BHRAMA_GET_PAGE_CONTEXT", includePageText });
    }
    if (!response) throw new Error("This browser page does not allow page-context access.");
    pageContext = response;
    titleElement.textContent = response.title || "Untitled page";
    urlElement.textContent = response.url || tab.url || "";
    selectionElement.textContent = response.selection || "No text selected yet";
  } catch (error) {
    pageContext = null;
    titleElement.textContent = "Page context unavailable";
    urlElement.textContent = "Open a regular webpage and try again.";
    selectionElement.textContent = "Browser-internal pages cannot be read.";
    showFeedback(error instanceof Error ? error.message : "Could not read this tab.");
  }
}

async function ensurePageContext(includePageText = false) {
  if (!pageContext || (includePageText && !pageContext.pageText)) {
    await loadPageContext(includePageText);
  }
  return pageContext;
}

async function openAssistant(prompt) {
  if (!prompt) return;
  const base = normalizeAssistantUrl(assistantUrlInput.value);
  await chrome.storage.local.set({ bhramaUrl: base });
  const target = `${base}/?prompt=${encodeURIComponent(prompt.slice(0, 10000))}`;
  await chrome.tabs.create({ url: target });
  window.close();
}

function contextBlock(includePageText) {
  if (!pageContext) return "";
  const parts = [
    `Page title: ${pageContext.title || "Untitled page"}`,
    `URL: ${pageContext.url || ""}`,
    pageContext.selection ? `Selected text:\n${pageContext.selection}` : "",
    includePageText && pageContext.pageText ? `Page text (excerpt):\n${pageContext.pageText}` : "",
  ].filter(Boolean);
  return parts.join("\n\n");
}

async function initialize() {
  const stored = await chrome.storage.local.get({ bhramaUrl: "http://localhost:3000" });
  assistantUrlInput.value = normalizeAssistantUrl(stored.bhramaUrl);
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  activeTab = tab || null;
  titleElement.textContent = tab?.title || "Current browser tab";
  urlElement.textContent = tab?.url || "Browser-internal pages may not be available.";
  selectionElement.textContent = "Page content is not read until you choose an action.";
}

assistantUrlInput.addEventListener("change", () => {
  assistantUrlInput.value = normalizeAssistantUrl(assistantUrlInput.value);
  void chrome.storage.local.set({ bhramaUrl: assistantUrlInput.value });
});

document.getElementById("refresh-page").addEventListener("click", () => void loadPageContext(false));
document.getElementById("summarize").addEventListener("click", async () => {
  const context = await ensurePageContext(true);
  if (!context) return showFeedback("Page context is unavailable for this tab.");
  void openAssistant(`Summarize this webpage. Separate the main ideas, useful details, and any caveats.\n\n${contextBlock(true)}`);
});
document.getElementById("ask-page").addEventListener("click", async () => {
  const context = await ensurePageContext(true);
  if (!context) return showFeedback("Page context is unavailable for this tab.");
  void openAssistant(`Help me understand this webpage. I will review your response before sending it.\n\n${contextBlock(true)}`);
});
document.getElementById("explain-selection").addEventListener("click", async () => {
  const context = await ensurePageContext(false);
  if (!context?.selection) return showFeedback("Select some webpage text first, then choose Explain selected text.");
  void openAssistant(`Explain the following selected text clearly, with any technical terms defined.\n\nPage: ${context.title}\nURL: ${context.url}\n\nSelected text:\n${context.selection}`);
});
document.getElementById("send-url").addEventListener("click", () => {
  const url = pageContext?.url || activeTab?.url;
  if (!url) return showFeedback("The current page URL is unavailable.");
  void openAssistant(`Help me review this webpage. Start with its URL and tell me what information would be useful to examine.\n\nURL: ${url}`);
});

void initialize();
