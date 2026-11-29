/* BHRAMA AI Sidebar — Manifest V3 Side Panel & Expandable Assistant
 * Communicates with the background service worker. No secret API keys here.
 */

const state = {
  user: null,
  theme: "dark",
  voiceOut: true,
  conversationId: null,
  provider: "openrouter",
  model: "openai/gpt-4o-mini",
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
  const el = $("ws-status");
  if (el) el.textContent = text;
}

function showAuthError(message) {
  const el = $("auth-error");
  if (!message) {
    el.hidden = true;
  } else {
    el.hidden = false;
    el.textContent = message;
  }
}

function renderAccount() {
  const signedIn = Boolean(state.user);
  $("account-signedout").hidden = signedIn;
  $("account-signedin").hidden = !signedIn;
  if (signedIn) {
    const name = state.user.name || state.user.email || "User";
    $("user-name").textContent = name;
    $("user-email").textContent = state.user.email || "";
    $("user-avatar").textContent = (name.charAt(0) || "B").toUpperCase();
  }
}

function renderMonitor() {
  const { enabled, paused, intervalSec } = state.monitor;
  const badge = $("monitor-badge");
  badge.textContent = !enabled ? "off" : paused ? "paused" : "on";
  badge.className = `monitor-badge ${!enabled ? "off" : paused ? "paused" : "on"}`;
  $("monitor-start").disabled = enabled;
  $("monitor-pause").disabled = !enabled || paused;
  $("monitor-stop").disabled = !enabled;
  $("monitor-interval").value = String(intervalSec || 30);
}

function updateModelOptions() {
  const sel = $("model-select");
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

function appendMessage(role, text) {
  const container = $("side-messages");
  const welcome = container.querySelector(".side-welcome");
  if (welcome) welcome.remove();

  const row = document.createElement("div");
  row.className = `msg-row ${role}`;
  row.innerHTML = `<span class="msg-label">${role === "user" ? "YOU" : "BHRAMA"}</span><div class="msg-bubble"></div>`;
  row.querySelector(".msg-bubble").textContent = text;
  container.appendChild(row);
  container.scrollTop = container.scrollHeight;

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
    // Speech synthesis error handled gracefully
  }
}

async function sendMessage(text, context = "") {
  if (!text) return;
  appendMessage("user", text);
  appendMessage("assistant", "Thinking…");

  const result = await send({
    type: "CHAT",
    text,
    context,
    provider: state.provider,
    model: state.model,
    conversationId: state.conversationId,
  });

  const container = $("side-messages");
  const lastBubble = container.lastElementChild?.querySelector(".msg-bubble");

  if (result?.ok) {
    if (result.conversationId) state.conversationId = result.conversationId;
    if (lastBubble) {
      lastBubble.textContent = result.answer || "No response received.";
      if (state.voiceOut) speakText(result.answer || "");
    }
  } else {
    if (lastBubble) {
      lastBubble.textContent = `Unable to complete: ${result?.error || "Check workspace connection."}`;
    }
  }
  container.scrollTop = container.scrollHeight;
}

async function summarizeCurrentPage() {
  const page = await send({ type: "CAPTURE_PAGE" });
  if (!page?.ok) {
    appendMessage("assistant", `Could not capture page: ${page?.error || "Make sure a standard web tab is open."}`);
    return;
  }
  await sendMessage(
    "Please summarize this webpage with executive summary, key takeaways, and relevant action points.",
    `Page title: ${page.title}\nURL: ${page.url}\n\nVisible Content:\n${page.text}`,
  );
}

async function explainSelectedText() {
  const sel = await send({ type: "READ_SELECTION" });
  if (!sel?.ok || !sel.selection) {
    appendMessage("assistant", "No text is selected on the page. Highlight some text first and click again.");
    return;
  }
  await sendMessage("Explain the following selected text clearly, breaking down complex terms and providing context:", sel.selection);
}

async function analyzeCurrentPage() {
  const page = await send({ type: "CAPTURE_PAGE" });
  if (!page?.ok) {
    appendMessage("assistant", `Could not analyze page: ${page?.error || "Active tab not reachable."}`);
    return;
  }
  await sendMessage(
    "Analyze this webpage structure, purpose, target audience, quality of content, and potential improvements.",
    `Title: ${page.title}\nURL: ${page.url}\n\nContent:\n${page.text}`,
  );
}

async function inspectPageErrors() {
  const errors = await send({ type: "GET_PAGE_ERRORS" });
  if (!errors?.ok || !errors.errors || errors.errors.length === 0) {
    appendMessage("assistant", "No JavaScript runtime errors detected on this page. Everything looks healthy!");
    return;
  }
  const errorSummary = errors.errors.map((e, i) => `${i + 1}. [${e.at}] ${e.message} (source: ${e.source || "inline"}:${e.line || 0})`).join("\n");
  await sendMessage(
    "I detected JavaScript runtime errors on the current webpage. Please diagnose the root cause and provide step-by-step fix recommendations:",
    `Detected Page Errors:\n${errorSummary}`,
  );
}

async function captureAndAnalyzeScreenshot() {
  appendMessage("user", "Analyze screenshot of active tab");
  appendMessage("assistant", "Capturing visible area and analyzing with AI vision…");

  const cap = await send({ type: "CAPTURE_VISIBLE_TAB" });
  if (!cap?.ok || !cap.dataUrl) {
    const container = $("side-messages");
    const lastBubble = container.lastElementChild?.querySelector(".msg-bubble");
    if (lastBubble) lastBubble.textContent = `Screenshot failed: ${cap?.error || "Active tab permission required."}`;
    return;
  }

  const result = await send({
    type: "VISION",
    image: cap.dataUrl,
    prompt: "Examine this webpage screenshot in detail. Describe visual components, layout, text elements, UX flow, and any noticeable issues.",
  });

  const container = $("side-messages");
  const lastBubble = container.lastElementChild?.querySelector(".msg-bubble");
  if (result?.ok) {
    if (lastBubble) {
      lastBubble.textContent = result.text || result.answer || "Screenshot analysis complete.";
      if (state.voiceOut) speakText(lastBubble.textContent);
    }
  } else {
    if (lastBubble) lastBubble.textContent = `Vision analysis error: ${result?.error || "Vision model unavailable."}`;
  }
}

async function loadHistory() {
  const drawer = $("history-drawer");
  const list = $("history-list");
  list.innerHTML = `<div class="history-empty">Loading conversations…</div>`;

  const res = await send({ type: "CONVERSATIONS" });
  if (res?.ok && Array.isArray(res.conversations) && res.conversations.length > 0) {
    list.innerHTML = "";
    res.conversations.forEach((conv) => {
      const item = document.createElement("div");
      item.className = "history-item";
      item.innerHTML = `<span class="history-item-title">${conv.title || "Untitled conversation"}</span><span style="font-size: 9px; color: var(--text-muted);">${conv.provider || ""}</span>`;
      item.addEventListener("click", () => {
        state.conversationId = conv.id;
        drawer.hidden = true;
        appendMessage("assistant", `Resumed conversation: "${conv.title}". Preview: ${conv.preview || "No preview"}`);
      });
      list.appendChild(item);
    });
  } else {
    list.innerHTML = `<div class="history-empty">No saved conversations found.</div>`;
  }
}

function initSpeechRecognition() {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    $("voice-input-btn").title = "Speech recognition not supported in this browser.";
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
      const input = $("composer-input");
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

  // Check backend me
  const me = await send({ type: "AUTH_ME" });
  if (me?.ok && me.user) state.user = me.user;
  renderAccount();

  // Check status
  const status = await send({ type: "STATUS" });
  if (status?.ok) {
    const ready = (status.providers || []).find((p) => p.status === "configured" || p.status === "running");
    setStatus(ready ? `Connected · ${ready.label}` : "Backend ready");
  } else {
    setStatus("Workspace offline");
  }

  initSpeechRecognition();

  // Listeners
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

  $("history-toggle-btn").addEventListener("click", () => {
    const drawer = $("history-drawer");
    drawer.hidden = !drawer.hidden;
    if (!drawer.hidden) void loadHistory();
  });

  $("new-chat-btn").addEventListener("click", () => {
    state.conversationId = null;
    $("history-drawer").hidden = true;
    $("side-messages").innerHTML = `
      <div class="side-welcome">
        <div class="welcome-orb"></div>
        <strong>New Conversation</strong>
        <p>Ready to assist. Ask anything or pick a tool above.</p>
      </div>`;
  });

  $("provider-select").addEventListener("change", (e) => {
    state.provider = e.target.value;
    updateModelOptions();
  });

  $("model-select").addEventListener("change", (e) => {
    state.model = e.target.value;
  });

  $("login-btn").addEventListener("click", async () => {
    showAuthError("");
    const email = $("login-email").value.trim();
    const password = $("login-password").value;
    if (!email || !password) {
      showAuthError("Please enter email and password.");
      return;
    }
    const result = await send({ type: "AUTH_LOGIN", email, password });
    if (result?.ok) {
      state.user = result.user;
      renderAccount();
      $("login-password").value = "";
    } else {
      showAuthError(result?.error || "Login failed.");
    }
  });

  $("register-btn").addEventListener("click", async () => {
    showAuthError("");
    const email = $("login-email").value.trim();
    const password = $("login-password").value;
    if (!email || !password) {
      showAuthError("Please enter email and password.");
      return;
    }
    const name = window.prompt("Full name (optional):") || "";
    const result = await send({ type: "AUTH_REGISTER", name, email, password });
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
    const res = await send({ type: "HANDOFF" });
    if (!res?.ok) showAuthError(`Handoff error: ${res?.error || "Sign in first."}`);
  });

  $("btn-summarize").addEventListener("click", () => void summarizeCurrentPage());
  $("btn-explain").addEventListener("click", () => void explainSelectedText());
  $("btn-analyze").addEventListener("click", () => void analyzeCurrentPage());
  $("btn-errors").addEventListener("click", () => void inspectPageErrors());
  $("btn-screenshot").addEventListener("click", () => void captureAndAnalyzeScreenshot());

  $("composer-send").addEventListener("click", () => {
    const input = $("composer-input");
    const text = input.value.trim();
    if (text) {
      input.value = "";
      void sendMessage(text);
    }
  });

  $("composer-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      const text = e.target.value.trim();
      if (text) {
        e.target.value = "";
        void sendMessage(text);
      }
    }
  });

  $("voice-input-btn").addEventListener("click", () => {
    if (!state.recognition) return;
    if (state.isRecording) {
      state.recognition.stop();
    } else {
      state.recognition.start();
    }
  });

  $("monitor-start").addEventListener("click", async () => {
    const res = await send({ type: "SET_MONITOR", enabled: true, paused: false });
    if (res?.ok) {
      state.monitor = res.monitor;
      renderMonitor();
    }
  });

  $("monitor-pause").addEventListener("click", async () => {
    const res = await send({ type: "SET_MONITOR", paused: true });
    if (res?.ok) {
      state.monitor = res.monitor;
      renderMonitor();
    }
  });

  $("monitor-stop").addEventListener("click", async () => {
    const res = await send({ type: "SET_MONITOR", enabled: false });
    if (res?.ok) {
      state.monitor = res.monitor;
      renderMonitor();
    }
  });

  $("monitor-interval").addEventListener("change", async (e) => {
    const intervalSec = Number(e.target.value);
    const res = await send({ type: "SET_MONITOR", intervalSec });
    if (res?.ok) {
      state.monitor = res.monitor;
      renderMonitor();
    }
  });

  $("open-workspace-btn").addEventListener("click", () => void send({ type: "OPEN_DASHBOARD" }));
}

void init();
