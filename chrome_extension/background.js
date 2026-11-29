/* BHRAMA background service worker (Manifest V3)
 * All network calls to the BHRAMA workspace happen here so the content script,
 * sidebar, and popup never hold credentials in untrusted context.
 * No private API keys live in this file.
 */

const DEFAULT_BASE_URL = "http://localhost:3000";

function getState() {
  return new Promise((resolve) => {
    chrome.storage.local.get(["baseUrl", "token", "user", "theme", "voiceOut", "monitor"], (value) => {
      resolve({
        baseUrl: value.baseUrl || DEFAULT_BASE_URL,
        token: value.token || null,
        user: value.user || null,
        theme: value.theme || "dark",
        voiceOut: value.voiceOut !== false,
        monitor: value.monitor || { enabled: false, intervalSec: 30, paused: false },
      });
    });
  });
}

function setState(patch) {
  return new Promise((resolve) => {
    chrome.storage.local.set(patch, resolve);
  });
}

function normalizeBase(value) {
  const fallback = DEFAULT_BASE_URL;
  try {
    const parsed = new URL(String(value || fallback));
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return fallback;
    return parsed.origin;
  } catch {
    return fallback;
  }
}

async function backend(path, options = {}, timeoutMs = 120000) {
  const { baseUrl, token } = await getState();
  const base = (baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, "");
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  let response;
  try {
    response = await fetch(`${base}${path}`, {
      method: options.method || "GET",
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    return {
      ok: false,
      error:
        error?.name === "TimeoutError"
          ? "BHRAMA workspace timed out. Is the backend server running?"
          : "Could not reach the BHRAMA workspace. Start it (npm run dev) and check the URL.",
    };
  }
  let data = {};
  try {
    data = await response.json();
  } catch {
    // Non-JSON response
  }
  if (!response.ok) {
    return { ok: false, status: response.status, error: data.error || `BHRAMA server returned ${response.status}.` };
  }
  return { ok: true, ...data };
}

chrome.runtime.onInstalled.addListener(async () => {
  const state = await getState();
  if (!state.baseUrl) await setState({ baseUrl: DEFAULT_BASE_URL });

  // Configure Side Panel behavior if supported
  if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
    try {
      await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
    } catch {
      // Ignored
    }
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    if (!message || typeof message.type !== "string") return;

    switch (message.type) {
      case "STATE": {
        sendResponse(await getState());
        return;
      }
      case "SET_BASE_URL": {
        const url = normalizeBase(message.baseUrl);
        await setState({ baseUrl: url });
        sendResponse({ ok: true, baseUrl: url });
        return;
      }
      case "SET_THEME": {
        await setState({ theme: message.theme === "light" ? "light" : "dark" });
        sendResponse({ ok: true });
        return;
      }
      case "SET_VOICE_OUT": {
        await setState({ voiceOut: message.enabled === true });
        sendResponse({ ok: true });
        return;
      }
      case "SET_MONITOR": {
        const state = await getState();
        const monitor = { ...state.monitor };
        if (typeof message.enabled === "boolean") monitor.enabled = message.enabled;
        if (typeof message.paused === "boolean") monitor.paused = message.paused;
        if (typeof message.intervalSec === "number" && [10, 30, 60, 120].includes(message.intervalSec)) {
          monitor.intervalSec = message.intervalSec;
        }
        if (!monitor.enabled) monitor.paused = false;
        await setState({ monitor });
        sendResponse({ ok: true, monitor });
        return;
      }
      case "AUTH_LOGIN": {
        const result = await backend("/api/auth", {
          method: "POST",
          body: { action: "login", email: message.email, password: message.password },
        });
        if (result.ok) await setState({ token: result.token, user: result.user });
        sendResponse(result);
        return;
      }
      case "AUTH_REGISTER": {
        const result = await backend("/api/auth", {
          method: "POST",
          body: { action: "register", name: message.name, email: message.email, password: message.password },
        });
        if (result.ok) await setState({ token: result.token, user: result.user });
        sendResponse(result);
        return;
      }
      case "AUTH_LOGOUT": {
        await backend("/api/auth", { method: "POST", body: { action: "logout" } });
        await setState({ token: null, user: null });
        sendResponse({ ok: true });
        return;
      }
      case "AUTH_ME": {
        const state = await getState();
        if (!state.token) {
          sendResponse({ ok: true, user: null });
          return;
        }
        const result = await backend("/api/auth/me");
        if (result.status === 401) await setState({ token: null, user: null });
        sendResponse(result);
        return;
      }
      case "HANDOFF": {
        const result = await backend("/api/auth/handoff", { method: "POST", body: {} });
        if (result.ok && result.code) {
          const state = await getState();
          const base = (state.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, "");
          await chrome.tabs.create({ url: `${base}/?bhrama_code=${encodeURIComponent(result.code)}` });
        }
        sendResponse(result);
        return;
      }
      case "STATUS": {
        sendResponse(await backend("/api/status"));
        return;
      }
      case "CONVERSATIONS": {
        sendResponse(await backend("/api/conversations"));
        return;
      }
      case "CHAT": {
        const result = await backend("/api/agent", {
          method: "POST",
          body: {
            message: message.text,
            provider: message.provider || "openrouter",
            model: message.model || "openai/gpt-4o-mini",
            agentKey: message.agentKey || "auto",
            context: message.context || "",
            fallbackEnabled: true,
            conversationId: message.conversationId,
          },
        });
        sendResponse(result);
        return;
      }
      case "SEARCH": {
        sendResponse(await backend("/api/search", { method: "POST", body: { query: message.query } }));
        return;
      }
      case "VISION": {
        sendResponse(
          await backend(
            "/api/vision",
            {
              method: "POST",
              body: { image: message.image, mimeType: "image/jpeg", prompt: message.prompt || "Explain what is visible in detail." },
            },
            90000,
          ),
        );
        return;
      }
      case "CAPTURE_VISIBLE_TAB": {
        try {
          const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
          if (!tab?.id) {
            sendResponse({ ok: false, error: "No active tab detected." });
            return;
          }
          const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "jpeg", quality: 85 });
          sendResponse({ ok: true, dataUrl });
        } catch (err) {
          sendResponse({ ok: false, error: err?.message || "Screenshot capture failed." });
        }
        return;
      }
      case "OPEN_SIDEBAR": {
        try {
          const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
          if (tab && chrome.sidePanel && chrome.sidePanel.open) {
            await chrome.sidePanel.open({ tabId: tab.id, windowId: tab.windowId });
            sendResponse({ ok: true });
            return;
          }
        } catch {
          // Handled below
        }
        sendResponse({ ok: false, error: "Side panel can be opened from the Chrome side panel icon in your toolbar." });
        return;
      }
      case "NOTIFY": {
        try {
          const iconUrl = chrome.runtime.getURL("icons/icon48.png");
          await chrome.notifications.create(`bhrama-${Date.now()}`, {
            type: "basic",
            iconUrl,
            title: String(message.title || "BHRAMA AI").slice(0, 100),
            message: String(message.message || "").slice(0, 300),
            priority: 2,
          });
          sendResponse({ ok: true });
        } catch {
          sendResponse({ ok: false, error: "Notifications are blocked in Chrome settings." });
        }
        return;
      }
      case "OPEN_DASHBOARD": {
        const state = await getState();
        await chrome.tabs.create({ url: (state.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, "") + "/" });
        sendResponse({ ok: true });
        return;
      }
      case "CAPTURE_PAGE": {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab?.id || !/^https?:/i.test(tab.url || "")) {
          sendResponse({ ok: false, error: "Please open a regular webpage first." });
          return;
        }
        try {
          const results = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: () => ({
              title: document.title || "Untitled page",
              url: location.href,
              text: (document.body?.innerText || "").replace(/\n{3,}/g, "\n\n").slice(0, 14000),
            }),
          });
          sendResponse({ ok: true, ...(results[0]?.result || {}) });
        } catch {
          sendResponse({ ok: false, error: "This page restricts content scripts (e.g. chrome:// or Web Store pages)." });
        }
        return;
      }
      case "READ_SELECTION": {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab?.id) {
          sendResponse({ ok: false, error: "No active tab." });
          return;
        }
        try {
          const results = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: () => ({ selection: (window.getSelection()?.toString() || "").trim() }),
          });
          sendResponse({ ok: true, selection: (results[0]?.result?.selection || "").slice(0, 4000) });
        } catch {
          sendResponse({ ok: false, error: "This page restricts content scripts." });
        }
        return;
      }
      case "GET_PAGE_ERRORS": {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab?.id) {
          sendResponse({ ok: true, errors: [] });
          return;
        }
        chrome.tabs.sendMessage(tab.id, { type: "GET_ERRORS" }, (res) => {
          void chrome.runtime.lastError;
          sendResponse(res || { ok: true, errors: [] });
        });
        return;
      }
      default:
        sendResponse({ ok: false, error: `Unknown message type ${message.type}.` });
    }
  })();
  return true; // Keep sendResponse active for async handlers
});
