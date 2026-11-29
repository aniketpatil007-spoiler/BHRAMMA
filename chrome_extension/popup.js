/* BHRAMA popup — quick chat, sign-in, page actions, provider selection, and tab-insight controls.
 * All backend calls go through the background service worker. No secret API keys here.
 */

const state = {
  user: null,
  theme: "dark",
  voiceOut: true,
  provider: "openrouter",
  model: "openai/gpt-4o-mini",
  conversationId: null,
  monitor: { enabled: false, paused: false, intervalSec: 30 },
  recognition: null,
  isRecording: false,
};

const send = (payload) =>
  new Promise((resolve) => {
    chrome.runtime.sendMessage(payload, (response) => {
      void chrome.runtime.lastError;
      resolve(response ?? { ok: false, error: "BHRAMA background worker is reloading." });
    });
  });

const $ = (id) => document.getElementById(id);

const PROVIDER_MODELS = {
  openrouter: ["openai/gpt-4o-mini", "google/gemini-2.5-flash", "meta-llama/llama-3.3-70b-instruct"],
  openai: ["gpt-4o-mini", "gpt-4.1-mini", "gpt-4.1"],
  gemini: ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-2.5-pro"],
  groq: ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b"],
  ollama: ["qwen3:4b", "qwen3:8b", "gemma3"],
};

function applyTheme() {
  document.body.dataset.theme = state.theme;
}

function setStatus(text) {
  const status = document.querySelector(".pop-status");
  if (status) status.textContent = text;
}

function showAuthError(message) {
  const el = $("auth-error");
  if (!message) el.hidden = true;
  else {
    el.hidden = false;
    el.textContent = message;
  }
}

function renderAccount() {
  const signedIn = Boolean(state.user);
  document.querySelector(".pop-account-signedout").hidden = signedIn;
  document.querySelector(".pop-account-signedin").hidden = !signedIn;
  if (signedIn) {
    const name = state.user.name || state.user.email || "User";
    $("user-name").textContent = name;
    $("user-email").textContent = state.user.email || "";
    $("user-avatar").textContent = (name.charAt(0) || "B").toUpperCase();
  }
}

function renderMonitor() {
  const { enabled, paused } = state.monitor;
  const label = !enabled ? "off" : paused ? "paused" : `on · every ${state.monitor.intervalSec}s`;
  const el = $("monitor-state");
  el.textContent = label;
  el.className = `pop-monitor-state ${enabled ? (paused ? "warn" : "on") : ""}`;
  $("monitor-start").disabled = enabled;
  $("monitor-pause").disabled = !enabled || paused;
  $("monitor-stop").disabled = !enabled;
}

function updateModelOptions() {
  const sel = $("pop-model");
  sel.innerHTML = "";
  const models = PROVIDER_MODELS[state.provider] || [state.model];
  models.forEach((m) => {
    const opt = document.createElement("option");
    opt.value = m;
    opt.textContent = m;
    if (m === state.model) opt.selected = true;
    sel.appendChild(opt);
  });
  if (!models.includes(state.model) && models[0]) {
    state.model = models[0];
  }
}

function addMessage(role, text) {
  const log = $("chat-log");
  const empty = log.querySelector(".pop-chat-empty");
  if (empty) empty.remove();
  const wrap = document.createElement("div");
  wrap.className = `pop-msg ${role === "user" ? "me" : ""}`;
  wrap.innerHTML = `<span class="pop-msg-label">${role === "user" ? "YOU" : "BHRAMA"}</span><div class="pop-msg-text"></div>`;
  wrap.querySelector(".pop-msg-text").textContent = text;
  log.appendChild(wrap);
  log.scrollTop = log.scrollHeight;
  persistMessage(role, text);

  if (role === "assistant" && state.voiceOut) {
    speakText(text);
  }
}

function speakText(text) {
  if (!window.speechSynthesis) return;
  try {
    window.speechSynthesis.cancel();
    const clean = text.replace(/[*#`_~]/g, " ").slice(0, 300);
    const utter = new SpeechSynthesisUtterance(clean);
    utter.rate = 1.05;
    window.speechSynthesis.speak(utter);
  } catch {
    // Graceful fallback
  }
}

function persistMessage(role, text) {
  chrome.storage.local.get({ quick: [] }, (value) => {
    const next = [...(value.quick || []), { role, text: String(text).slice(0, 2000), at: Date.now() }].slice(-10);
    chrome.storage.local.set({ quick: next });
  });
}

async function quickChat(promptText = null, context = "") {
  const input = $("chat-input");
  const text = promptText || input.value.trim();
  if (!text) return;
  if (!promptText) input.value = "";

  addMessage("user", text);
  addMessage("assistant", "Thinking…");

  const result = await send({
    type: "CHAT",
    text,
    context,
    provider: state.provider,
    model: state.model,
    conversationId: state.conversationId,
  });

  const log = $("chat-log");
  const last = log.lastElementChild;
  if (last) last.remove();

  if (result?.ok) {
    if (result.conversationId) state.conversationId = result.conversationId;
    addMessage("assistant", result.answer || "BHRAMA returned an empty response.");
  } else {
    addMessage("assistant", `I couldn't complete that: ${result?.error || "unknown error"}.`);
  }
}

async function summarizePage() {
  const page = await send({ type: "CAPTURE_PAGE" });
  if (!page?.ok) {
    addMessage("assistant", `Couldn't read this page: ${page?.error || "unknown error"}.`);
    return;
  }
  await quickChat(
    "Summarize this webpage for me: main ideas, key details, and actionable takeaways.",
    `Page title: ${page.title}\nURL: ${page.url}\n\nVisible text:\n${page.text}`,
  );
}

async function explainSelection() {
  const result = await send({ type: "READ_SELECTION" });
  if (!result?.ok || !result.selection) {
    addMessage("assistant", "No text is selected. Highlight text on the page first.");
    return;
  }
  await quickChat("Explain this selected text clearly and precisely:", result.selection);
}

async function analyzePage() {
  const page = await send({ type: "CAPTURE_PAGE" });
  if (!page?.ok) {
    addMessage("assistant", `Could not analyze page: ${page?.error || "unknown error"}.`);
    return;
  }
  await quickChat(
    "Analyze this webpage content structure, key arguments, and relevance:",
    `Page title: ${page.title}\nURL: ${page.url}\n\nText:\n${page.text}`,
  );
}

async function inspectErrors() {
  const errors = await send({ type: "GET_PAGE_ERRORS" });
  if (!errors?.ok || !errors.errors || errors.errors.length === 0) {
    addMessage("assistant", "No JavaScript runtime errors found on the active page.");
    return;
  }
  const summary = errors.errors.map((e, i) => `${i + 1}. [${e.at}] ${e.message} at ${e.source || "page"}:${e.line || 0}`).join("\n");
  await quickChat(
    "Analyze these webpage JavaScript errors and recommend step-by-step solutions:",
    summary,
  );
}

async function captureScreenshot() {
  addMessage("user", "Analyze page screenshot");
  addMessage("assistant", "Capturing visible tab and analyzing with AI vision…");

  const cap = await send({ type: "CAPTURE_VISIBLE_TAB" });
  if (!cap?.ok || !cap.dataUrl) {
    const log = $("chat-log");
    const last = log.lastElementChild;
    if (last) last.remove();
    addMessage("assistant", `Screenshot failed: ${cap?.error || "Active tab permission needed."}`);
    return;
  }

  const result = await send({
    type: "VISION",
    image: cap.dataUrl,
    prompt: "Examine this page screenshot in detail. Describe visual layout, key components, text, and any apparent UI issues.",
  });

  const log = $("chat-log");
  const last = log.lastElementChild;
  if (last) last.remove();

  if (result?.ok) {
    addMessage("assistant", result.text || result.answer || "Screenshot analysis complete.");
  } else {
    addMessage("assistant", `Vision analysis failed: ${result?.error || "Vision model unavailable."}`);
  }
}

async function runSearch() {
  const input = $("search-input");
  const query = input.value.trim();
  if (!query) return;
  input.value = "";
  addMessage("user", `Search the web: ${query}`);
  const result = await send({ type: "SEARCH", query });
  if (result?.ok) {
    const lines = (result.results || []).map((item, index) => `${index + 1}. ${item.title}\n   ${item.url}`).join("\n");
    addMessage("assistant", `${result.answer ? `Tavily: ${result.answer}\n\n` : ""}${lines || "No results."}`);
  } else {
    addMessage("assistant", `Web search failed: ${result?.error || "Tavily is not configured on the server."}`);
  }
}

function initSpeechRecognition() {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    $("voice-input-btn").hidden = true;
    return;
  }
  const rec = new SpeechRec();
  rec.continuous = false;
  rec.interimResults = false;
  rec.lang = "en-US";

  rec.onstart = () => {
    state.isRecording = true;
    $("voice-input-btn").classList.add("recording");
  };

  rec.onresult = (event) => {
    const transcript = event.results[0]?.[0]?.transcript;
    if (transcript) {
      const input = $("chat-input");
      input.value = (input.value ? input.value + " " : "") + transcript;
      input.focus();
    }
  };

  rec.onerror = () => {
    state.isRecording = false;
    $("voice-input-btn").classList.remove("recording");
  };

  rec.onend = () => {
    state.isRecording = false;
    $("voice-input-btn").classList.remove("recording");
  };

  state.recognition = rec;
}

async function init() {
  const stateResult = await send({ type: "STATE" });
  if (stateResult?.theme) state.theme = stateResult.theme;
  if (typeof stateResult?.voiceOut === "boolean") state.voiceOut = stateResult.voiceOut;
  if (stateResult?.monitor) state.monitor = stateResult.monitor;
  if (stateResult?.user) state.user = stateResult.user;

  applyTheme();
  renderAccount();
  renderMonitor();
  updateModelOptions();

  $("voice-btn").classList.toggle("on", state.voiceOut);

  const me = await send({ type: "AUTH_ME" });
  if (me?.ok && me.user) state.user = me.user;
  renderAccount();

  const status = await send({ type: "STATUS" });
  if (status?.ok) {
    const ready = (status.providers || []).find((item) => item.status === "configured" || item.status === "running");
    setStatus(ready ? `ready · ${ready.label}` : "backend ready");
  } else {
    setStatus("workspace offline");
  }

  initSpeechRecognition();

  chrome.storage.local.get({ quick: [] }, (value) => {
    const log = $("chat-log");
    const empty = log.querySelector(".pop-chat-empty");
    (value.quick || []).slice(-4).forEach((item) => {
      const wrap = document.createElement("div");
      wrap.className = `pop-msg ${item.role === "user" ? "me" : ""}`;
      wrap.innerHTML = `<span class="pop-msg-label">${item.role === "user" ? "YOU" : "BHRAMA"}</span><div class="pop-msg-text"></div>`;
      wrap.querySelector(".pop-msg-text").textContent = item.text;
      if (empty) log.insertBefore(wrap, empty);
      else log.appendChild(wrap);
    });
    log.scrollTop = log.scrollHeight;
  });

  $("theme-btn").addEventListener("click", async () => {
    state.theme = state.theme === "dark" ? "light" : "dark";
    await send({ type: "SET_THEME", theme: state.theme });
    applyTheme();
  });

  $("voice-btn").addEventListener("click", async () => {
    state.voiceOut = !state.voiceOut;
    await send({ type: "SET_VOICE_OUT", enabled: state.voiceOut });
    $("voice-btn").classList.toggle("on", state.voiceOut);
    if (!state.voiceOut && window.speechSynthesis) window.speechSynthesis.cancel();
  });

  $("voice-input-btn").addEventListener("click", () => {
    if (!state.recognition) return;
    if (state.isRecording) state.recognition.stop();
    else state.recognition.start();
  });

  $("pop-provider").addEventListener("change", (e) => {
    state.provider = e.target.value;
    updateModelOptions();
  });

  $("pop-model").addEventListener("change", (e) => {
    state.model = e.target.value;
  });

  $("login-btn").addEventListener("click", async () => {
    showAuthError("");
    const result = await send({ type: "AUTH_LOGIN", email: $("login-email").value, password: $("login-password").value });
    if (result?.ok) {
      state.user = result.user;
      renderAccount();
      $("login-password").value = "";
    } else {
      showAuthError(result?.error || "Sign-in failed.");
    }
  });

  $("register-btn").addEventListener("click", async () => {
    showAuthError("");
    const name = (state.user ? "" : window.prompt("Your name (optional):") || "").trim();
    const result = await send({ type: "AUTH_REGISTER", name, email: $("login-email").value, password: $("login-password").value });
    if (result?.ok) {
      state.user = result.user;
      renderAccount();
      $("login-password").value = "";
    } else {
      showAuthError(result?.error || "Registration failed.");
    }
  });

  $("logout-btn").addEventListener("click", async () => {
    await send({ type: "AUTH_LOGOUT" });
    state.user = null;
    renderAccount();
  });

  $("handoff-btn").addEventListener("click", async () => {
    const result = await send({ type: "HANDOFF" });
    if (!result?.ok) showAuthError(`Handoff failed: ${result?.error || "sign in first"}.`);
  });

  $("chat-send").addEventListener("click", () => void quickChat());
  $("chat-input").addEventListener("keydown", (event) => {
    if (event.key === "Enter") void quickChat();
  });

  $("summarize-btn").addEventListener("click", () => void summarizePage());
  $("explain-btn").addEventListener("click", () => void explainSelection());
  $("analyze-btn").addEventListener("click", () => void analyzePage());
  $("errors-btn").addEventListener("click", () => void inspectErrors());
  $("screenshot-btn").addEventListener("click", () => void captureScreenshot());

  $("search-btn").addEventListener("click", () => void runSearch());
  $("search-input").addEventListener("keydown", (event) => {
    if (event.key === "Enter") void runSearch();
  });

  $("open-sidebar-btn").addEventListener("click", () => void send({ type: "OPEN_SIDEBAR" }));
  $("sidebar-btn").addEventListener("click", () => void send({ type: "OPEN_SIDEBAR" }));
  $("dashboard-btn").addEventListener("click", () => void send({ type: "OPEN_DASHBOARD" }));

  $("settings-btn").addEventListener("click", async () => {
    const current = (await send({ type: "STATE" }))?.baseUrl || "http://localhost:3000";
    const value = window.prompt("BHRAMA workspace URL:", current);
    if (value) await send({ type: "SET_BASE_URL", baseUrl: value });
  });

  $("monitor-interval").value = String(state.monitor.intervalSec);
  $("monitor-interval").addEventListener("change", async (event) => {
    const result = await send({ type: "SET_MONITOR", intervalSec: Number(event.target.value) });
    if (result?.ok) {
      state.monitor = result.monitor;
      renderMonitor();
    }
  });

  $("monitor-start").addEventListener("click", async () => {
    const result = await send({ type: "SET_MONITOR", enabled: true, paused: false });
    if (result?.ok) {
      state.monitor = result.monitor;
      renderMonitor();
    }
  });

  $("monitor-pause").addEventListener("click", async () => {
    const result = await send({ type: "SET_MONITOR", paused: true });
    if (result?.ok) {
      state.monitor = result.monitor;
      renderMonitor();
    }
  });

  $("monitor-stop").addEventListener("click", async () => {
    const result = await send({ type: "SET_MONITOR", enabled: false });
    if (result?.ok) {
      state.monitor = result.monitor;
      renderMonitor();
    }
  });
}

void init();
