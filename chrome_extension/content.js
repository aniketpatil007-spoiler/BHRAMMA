/* BHRAMA floating assistant — injected into regular web pages.
 *
 * Privacy contract:
 *  - No network requests from this file; everything routes through the
 *    background service worker (which holds the auth token).
 *  - Page context = title, URL, visible text. Form fields, input values,
 *    cookies and passwords are never read.
 *  - The intelligent tab monitor only runs after an explicit Start, shows a
 *    visible indicator, and notifies via Chrome notifications.
 */

(() => {
  if (window.__bhramaInjected) return;
  window.__bhramaInjected = true;
  if (!/^https?:/i.test(location.protocol)) return;

  const state = {
    open: false,
    theme: "dark",
    voiceOut: true,
    listening: false,
    busy: false,
    user: null,
    monitor: { enabled: false, intervalSec: 30, paused: false },
    monitorTimer: null,
    lastSnapshot: "",
    seenErrors: 0,
  };

  const recentErrors = [];
  function pushError(entry) {
    recentErrors.push({
      message: String(entry.message || "Unknown error").slice(0, 300),
      source: String(entry.source || "page").slice(0, 200),
      line: entry.line || 0,
      at: new Date().toISOString().slice(11, 19),
    });
    if (recentErrors.length > 12) recentErrors.shift();
  }
  window.addEventListener("error", (event) => pushError({ message: event.message, source: event.filename, line: event.lineno }));
  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason;
    pushError({ message: reason instanceof Error ? reason.message : String(reason).slice(0, 200) });
  });

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "GET_ERRORS") {
      sendResponse({ ok: true, errors: [...recentErrors] });
      return true;
    }
    if (message?.type === "TOGGLE_PANEL") {
      togglePanel();
      sendResponse({ ok: true, open: state.open });
      return true;
    }
  });

  const send = (payload) =>
    new Promise((resolve) => {
      chrome.runtime.sendMessage(payload, (response) => {
        void chrome.runtime.lastError;
        resolve(response ?? { ok: false, error: "BHRAMA extension is reloading. Try again." });
      });
    });

  /* ---------- UI ---------- */

  const fab = document.createElement("div");
  fab.id = "bhrama-fab";
  fab.innerHTML = `<span>B</span><span class="bhrama-fab-dot"></span>`;
  fab.title = "BHRAMA assistant";
  document.documentElement.appendChild(fab);

  const panel = document.createElement("div");
  panel.id = "bhrama-panel";
  panel.dataset.open = "false";
  panel.dataset.theme = "dark";
  panel.innerHTML = `
    <div class="bh-head">
      <div class="bh-orb"></div>
      <div class="bh-head-copy"><strong>BHRAMA</strong><span class="bh-sub">On-screen assistant</span></div>
      <button class="bh-icon-btn bh-theme-btn" title="Toggle theme">◐</button>
      <button class="bh-icon-btn bh-close-btn" title="Close panel">✕</button>
    </div>
    <div class="bh-status-line">
      <span class="bh-status-dot"></span>
      <span class="bh-status-text">Checking BHRAMA…</span>
      <button class="bh-auth-btn">Sign in</button>
    </div>
    <div class="bh-monitor">
      <span class="bh-monitor-label">TAB INSIGHTS</span>
      <select class="bh-monitor-interval" title="Analysis interval">
        <option value="10">10s</option>
        <option value="30" selected>30s</option>
        <option value="60">60s</option>
        <option value="120">2m</option>
      </select>
      <button class="bh-monitor-btn primary bh-monitor-start">Start</button>
      <button class="bh-monitor-btn bh-monitor-pause" disabled>Pause</button>
      <button class="bh-monitor-btn bh-monitor-stop" disabled>Stop</button>
      <span class="bh-monitor-state"></span>
    </div>
    <div class="bh-messages">
      <div class="bh-empty">
        <div class="bh-orb"></div>
        <strong>What are you working on?</strong>
        <p>Ask BHRAMA about this page, selected text, code errors, or start tab insights for hands-on guidance. Nothing is captured until you act.</p>
      </div>
    </div>
    <div class="bh-search-row">
      <input class="bh-search-input" type="text" placeholder="Web search query…" />
      <button class="bh-search-go">Search</button>
    </div>
    <div class="bh-actions">
      <button class="bh-chip" data-act="summarize">Summarize page</button>
      <button class="bh-chip" data-act="explain-selection">Explain selection</button>
      <button class="bh-chip" data-act="analyze">Analyze page</button>
      <button class="bh-chip" data-act="errors">Code errors</button>
      <button class="bh-chip" data-act="screenshot">Screenshot</button>
      <button class="bh-chip" data-act="search">Web search</button>
      <button class="bh-chip" data-act="voice">Voice</button>
      <button class="bh-chip" data-act="dashboard">Dashboard</button>
    </div>
    <div class="bh-composer">
      <textarea class="bh-input" rows="1" placeholder="Ask BHRAMA…" aria-label="Message BHRAMA"></textarea>
      <button class="bh-send" title="Send" aria-label="Send">➤</button>
    </div>
    <div class="bh-composer-foot">
      <span>On-page form fields & passwords are never read.</span>
      <button class="bh-voice-out-toggle">Voice out: on</button>
    </div>`;
  document.documentElement.appendChild(panel);

  const $ = (selector) => panel.querySelector(selector);
  const messagesEl = $(".bh-messages");
  const inputEl = $(".bh-input");
  const sendBtn = $(".bh-send");
  const statusDot = $(".bh-status-dot");
  const statusText = $(".bh-status-text");
  const authBtn = $(".bh-auth-btn");
  const monitorStateEl = $(".bh-monitor-state");

  fab.addEventListener("click", () => togglePanel());
  $(".bh-close-btn").addEventListener("click", () => togglePanel(false));
  $(".bh-theme-btn").addEventListener("click", async () => {
    state.theme = state.theme === "dark" ? "light" : "dark";
    const result = await send({ type: "SET_THEME", theme: state.theme });
    if (result?.ok) applyTheme();
  });
  $(".bh-auth-btn").addEventListener("click", async () => {
    if (state.user) {
      await send({ type: "AUTH_LOGOUT" });
      state.user = null;
      refreshStatusLine();
      return;
    }
    // The popup holds the full sign-in form; focus it via a dashboard-less prompt.
    const email = window.prompt("Sign in via the BHRAMA popup (recommended). Or enter email:");
    if (!email) return;
    const password = window.prompt(`Password for ${email}:`);
    if (!password) return;
    const result = await send({ type: "AUTH_LOGIN", email, password });
    if (result?.ok) {
      state.user = result.user;
      refreshStatusLine();
      addMessage("assistant", `Signed in as ${result.user?.name || result.user?.email}. Conversations now save to your account.`);
    } else {
      addMessage("assistant", `Sign-in failed: ${result?.error || "unknown error"}. You can also sign in from the extension popup.`);
    }
  });
  sendBtn.addEventListener("click", () => void chat(inputEl.value));
  inputEl.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      void chat(inputEl.value);
    }
  });
  $(".bh-voice-out-toggle").addEventListener("click", async (event) => {
    state.voiceOut = !state.voiceOut;
    event.currentTarget.textContent = `Voice out: ${state.voiceOut ? "on" : "off"}`;
    await send({ type: "SET_VOICE_OUT", enabled: state.voiceOut });
  });
  document.querySelectorAll(".bh-chip").forEach((chip) => chip.addEventListener("click", () => void runAction(chip.dataset.act)));
  $(".bh-search-row").addEventListener("submit", (event) => event.preventDefault());
  $(".bh-search-go").addEventListener("click", () => {
    const query = $(".bh-search-input").value.trim();
    if (query) void runWebSearch(query);
  });
  $(".bh-search-input").addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      const query = event.target.value.trim();
      if (query) void runWebSearch(query);
    }
  });

  // Monitor controls
  $(".bh-monitor-interval").addEventListener("change", (event) => {
    void send({ type: "SET_MONITOR", intervalSec: Number(event.target.value) }).then((result) => {
      if (result?.ok) state.monitor = result.monitor;
    });
  });
  $(".bh-monitor-start").addEventListener("click", () => void setMonitor(true, false));
  $(".bh-monitor-pause").addEventListener("click", () => void setMonitor(state.monitor.enabled, true));
  $(".bh-monitor-stop").addEventListener("click", () => void setMonitor(false, false));

  function applyTheme() {
    panel.dataset.theme = state.theme;
  }

  function togglePanel(force) {
    state.open = typeof force === "boolean" ? force : !state.open;
    panel.dataset.open = String(state.open);
    if (state.open) setTimeout(() => inputEl.focus(), 240);
  }

  function refreshStatusLine() {
    if (state.user) {
      authBtn.textContent = "Sign out";
      statusText.textContent = `Signed in as ${state.user.name || state.user.email}`;
    } else {
      authBtn.textContent = "Sign in";
      statusText.textContent = "Guest · conversations save to your workspace";
    }
  }

  function setMonitorEmpty() {
    const empty = panel.querySelector(".bh-empty");
    if (empty) empty.remove();
  }

  function addMessage(role, text, toolTrace = []) {
    setMonitorEmpty();
    const wrap = document.createElement("div");
    wrap.className = `bh-msg ${role === "assistant" ? "bh-ai" : "bh-user"}`;
    const time = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    wrap.innerHTML = `
      <div class="bh-msg-avatar">${role === "assistant" ? "◆" : "Y"}</div>
      <div class="bh-msg-body">
        <div class="bh-msg-meta"><strong>${role === "assistant" ? "BHRAMA" : "You"}</strong><span>${time}</span></div>
        <div class="bh-msg-text"></div>
        <div class="bh-msg-tools"></div>
      </div>`;
    wrap.querySelector(".bh-msg-text").textContent = text;
    const toolsEl = wrap.querySelector(".bh-msg-tools");
    toolTrace.forEach((entry) => {
      const chip = document.createElement("span");
      chip.className = "bh-msg-tool";
      chip.textContent = `${entry.name} · ${String(entry.status).replace(/_/g, " ")}`;
      chip.title = entry.summary || "";
      toolsEl.appendChild(chip);
    });
    messagesEl.appendChild(wrap);
    messagesEl.scrollTop = messagesEl.scrollHeight;
    return wrap;
  }

  function showThinking(label = "Thinking…") {
    const wrap = document.createElement("div");
    wrap.className = "bh-msg bh-ai";
    wrap.id = "bh-thinking";
    wrap.innerHTML = `
      <div class="bh-msg-avatar">◆</div>
      <div class="bh-msg-body"><div class="bh-think"><i></i><i></i><i></i><span></span></div></div>`;
    wrap.querySelector("span").textContent = label;
    messagesEl.appendChild(wrap);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function hideThinking() {
    document.getElementById("bh-thinking")?.remove();
  }

  function speak(text) {
    if (!state.voiceOut || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(String(text).slice(0, 2500));
    utterance.rate = 1;
    window.speechSynthesis.speak(utterance);
  }

  function pageContext() {
    return {
      title: document.title || "Untitled page",
      url: location.href,
      text: (document.body?.innerText || "").replace(/\n{3,}/g, "\n\n").slice(0, 14000),
    };
  }

  async function chat(rawText, context = "") {
    const text = rawText.trim();
    if (!text || state.busy) return;
    inputEl.value = "";
    state.busy = true;
    sendBtn.disabled = true;
    addMessage("user", text);
    showThinking();
    const result = await send({ type: "CHAT", text, context });
    hideThinking();
    state.busy = false;
    sendBtn.disabled = false;
    if (result?.ok) {
      addMessage("assistant", result.answer || "BHRAMA returned an empty answer.", result.toolTrace || []);
      speak(result.answer || "");
    } else {
      addMessage("assistant", `I couldn't complete that: ${result?.error || "unknown error"}. Check that the BHRAMA workspace is running.`);
    }
  }

  async function runWebSearch(query) {
    $(".bh-search-row").classList.remove("on");
    $(".bh-search-input").value = "";
    addMessage("user", `Search the web: ${query}`);
    showThinking("Searching…");
    const result = await send({ type: "SEARCH", query });
    hideThinking();
    if (result?.ok) {
      const lines = (result.results || [])
        .map((item, index) => `${index + 1}. ${item.title}\n   ${item.url}\n   ${(item.content || "").slice(0, 260)}`)
        .join("\n\n");
      const answer = result.answer ? `Tavily summary: ${result.answer}\n\n` : "";
      addMessage("assistant", `${answer}${lines || "No results were returned."}`);
    } else {
      addMessage("assistant", `Web search failed: ${result?.error || "Tavily is not configured on the BHRAMA server (TAVILY_API_KEY)."} You can still ask me anything else.`);
    }
  }

  async function captureScreenImage() {
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 1 }, audio: false });
    const video = document.createElement("video");
    video.srcObject = stream;
    video.muted = true;
    await video.play();
    await new Promise((resolve) => {
      if (video.videoWidth) resolve();
      else video.onloadedmetadata = () => resolve();
    });
    const scale = Math.min(1, 2200 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const image = canvas.toDataURL("image/jpeg", 0.75).split(",")[1];
    stream.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
    return image;
  }

  async function runAction(action) {
    if (state.busy) return;
    switch (action) {
      case "summarize": {
        const page = pageContext();
        void chat("Summarize this webpage for me.", `Page title: ${page.title}\nURL: ${page.url}\n\nVisible text:\n${page.text}`);
        return;
      }
      case "analyze": {
        const page = pageContext();
        void chat("Analyze this webpage in depth: purpose, key content, structure, and anything I should verify.", `Page title: ${page.title}\nURL: ${page.url}\n\nVisible text:\n${page.text}`);
        return;
      }
      case "explain-selection": {
        const result = await send({ type: "READ_SELECTION" });
        if (!result?.ok || !result.selection) {
          addMessage("assistant", "No text is selected. Highlight some text on the page first, then press Explain selection.");
          return;
        }
        void chat("Explain this selected text clearly and precisely.", `Selection from ${document.title} (${location.href}):\n\n${result.selection}`);
        return;
      }
      case "errors": {
        if (recentErrors.length === 0) {
          addMessage("assistant", "No JavaScript errors have been captured on this page since the extension loaded. If an error happens, refresh the page and it will be captured here.");
          return;
        }
        const list = recentErrors.map((error, index) => `${index + 1}. [${error.at}] ${error.message} (${error.source}:${error.line || "?"})`).join("\n");
        void chat("Diagnose these JavaScript errors from my current page. For each: what it means, the most likely cause, and the fix.", `Page: ${document.title} (${location.href})\n\nErrors captured by BHRAMA:\n${list}`);
        return;
      }
      case "screenshot": {
        if (!navigator.mediaDevices?.getDisplayMedia) {
          addMessage("assistant", "Screen capture is not available in this browser context.");
          return;
        }
        addMessage("user", "Analyze a screenshot of my screen");
        showThinking("Choose the screen or window to share…");
        try {
          const image = await captureScreenImage();
          showThinking("Analyzing…");
          const result = await send({ type: "VISION", image, prompt: "Explain what is visible. If there is an error, code or a circuit, identify it and explain it. Give one concrete next step." });
          hideThinking();
          addMessage("assistant", result?.ok ? result.answer : `Screenshot analysis failed: ${result?.error || "unknown error"}.`, result?.toolTrace || []);
          if (result?.ok) speak(result.answer || "");
        } catch (error) {
          hideThinking();
          addMessage("assistant", error?.name === "NotAllowedError" ? "Screen capture was cancelled — nothing was shared." : `Screenshot failed: ${error?.message || "unknown error"}.`);
        }
        return;
      }
      case "search": {
        $(".bh-search-row").classList.toggle("on");
        $(".bh-search-input").focus();
        return;
      }
      case "voice": {
        void toggleMic();
        return;
      }
      case "dashboard": {
        void send({ type: "OPEN_DASHBOARD" });
        return;
      }
    }
  }

  /* ---------- voice input ---------- */

  let recognition = null;
  async function toggleMic() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      addMessage("assistant", "Voice input is not supported by this browser. Use a Chromium-based browser.");
      return;
    }
    if (state.listening) {
      recognition?.stop();
      return;
    }
    recognition = new SpeechRecognition();
    recognition.lang = "en-US";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript?.trim();
      if (transcript) inputEl.value = transcript;
    };
    recognition.onerror = () => {
      state.listening = false;
      updateVoiceChip();
      addMessage("assistant", "Microphone input ended. Check the browser's permission and try again.");
    };
    recognition.onend = () => {
      state.listening = false;
      updateVoiceChip();
    };
    try {
      recognition.start();
      state.listening = true;
      updateVoiceChip();
      addMessage("assistant", "Listening… speak once, then I'll fill the message box for your review.");
    } catch {
      state.listening = false;
      updateVoiceChip();
    }
  }

  function updateVoiceChip() {
    const chip = document.querySelector('.bh-chip[data-act="voice"]');
    if (chip) chip.textContent = state.listening ? "Stop mic" : "Voice";
    if (state.listening) chip.classList.add("bh-voice-rec");
    else chip.classList.remove("bh-voice-rec");
  }

  /* ---------- intelligent tab monitor ---------- */

  function djb2(input) {
    let hash = 5381;
    for (let index = 0; index < input.length; index += 1) {
      hash = (hash * 33) ^ input.charCodeAt(index);
    }
    return (hash >>> 0).toString(16);
  }

  function updateMonitorUI() {
    const { enabled, paused } = state.monitor;
    fab.dataset.monitor = enabled ? (paused ? "paused" : "active") : "off";
    $(".bh-monitor-start").disabled = enabled;
    $(".bh-monitor-pause").disabled = !enabled || paused;
    $(".bh-monitor-stop").disabled = !enabled;
    monitorStateEl.textContent = !enabled ? "" : paused ? "paused" : `every ${state.monitor.intervalSec}s`;
    monitorStateEl.classList.toggle("warn", paused);
  }

  async function setMonitor(enabled, paused) {
    const result = await send({ type: "SET_MONITOR", enabled, paused });
    if (result?.ok) state.monitor = result.monitor;
    if (enabled && !paused) {
      startMonitorLoop();
      addMessage("assistant", `Tab insights started — I'll watch this tab every ${state.monitor.intervalSec}s and notify you when something relevant changes or a new error appears. Stop it anytime. Form fields and passwords are never read.`);
    } else if (!enabled) {
      stopMonitorLoop();
      addMessage("assistant", "Tab insights stopped. This tab is no longer being watched.");
    } else {
      addMessage("assistant", "Tab insights paused.");
    }
    updateMonitorUI();
  }

  function startMonitorLoop() {
    stopMonitorLoop();
    state.lastSnapshot = "";
    state.seenErrors = recentErrors.length;
    const tick = () => {
      if (!state.monitor.enabled || state.monitor.paused) return;
      const visibleText = (document.body?.innerText || "").slice(0, 4000);
      const snapshot = `${location.href}::${djb2(visibleText)}`;
      const newErrors = recentErrors.slice(state.seenErrors);
      const pageChanged = state.lastSnapshot !== "" && snapshot !== state.lastSnapshot;
      state.lastSnapshot = snapshot;
      if (pageChanged || newErrors.length > 0) {
        state.seenErrors = recentErrors.length;
        void handleMonitorFinding(pageChanged, newErrors);
      }
    };
    tick();
    state.monitorTimer = setInterval(tick, state.monitor.intervalSec * 1000);
  }

  function stopMonitorLoop() {
    if (state.monitorTimer) clearInterval(state.monitorTimer);
    state.monitorTimer = null;
  }

  async function handleMonitorFinding(pageChanged, newErrors) {
    const page = pageContext();
    const context = [
      `I am monitoring this tab (${page.title}, ${page.url}).`,
      pageChanged ? "The visible content changed." : "The content did not change.",
      newErrors.length > 0 ? `New JavaScript errors since last check:\n${newErrors.map((error) => `- ${error.message} (${error.source}:${error.line || "?"})`).join("\n")}` : "No new errors.",
      `\nVisible text (first part):\n${page.text.slice(0, 5000)}`,
    ].join("\n");
    const result = await send({
      type: "CHAT",
      text: "This is an automated tab-insight check. If something is genuinely worth telling me (a new error, a broken build, a changed result, a useful next step), reply with a short notification (max 200 characters). If nothing meaningful changed, reply with exactly: SILENT",
      context,
    });
    if (!result?.ok) return;
    const reply = String(result.answer || "").trim();
    if (!reply || /^silent$/i.test(reply)) return;
    await send({ type: "NOTIFY", title: "BHRAMA tab insight", message: reply });
    addMessage("assistant", `Tab insight: ${reply}`);
  }

  window.addEventListener("pagehide", () => {
    if (state.monitor.enabled) {
      void send({ type: "SET_MONITOR", enabled: false });
      state.monitor.enabled = false;
      stopMonitorLoop();
      updateMonitorUI();
    }
    recognition?.stop();
    window.speechSynthesis?.cancel();
  });

  /* ---------- init ---------- */

  async function init() {
    const result = await send({ type: "STATE" });
    if (result?.theme) state.theme = result.theme;
    if (typeof result?.voiceOut === "boolean") state.voiceOut = result.voiceOut;
    if (result?.monitor) state.monitor = result.monitor;
    if (result?.user) state.user = result.user;
    else {
      const me = await send({ type: "AUTH_ME" });
      if (me?.ok && me.user) state.user = me.user;
    }
    applyTheme();
    refreshStatusLine();
    updateMonitorUI();
    const voiceOutBtn = $(".bh-voice-out-toggle");
    if (voiceOutBtn) voiceOutBtn.textContent = `Voice out: ${state.voiceOut ? "on" : "off"}`;
    if (state.monitor.enabled && !state.monitor.paused) startMonitorLoop();

    const status = await send({ type: "STATUS" });
    if (status?.ok) {
      const readyProvider = (status.providers || []).find((item) => item.status === "configured" || item.status === "running");
      if (readyProvider) {
        statusDot.classList.add("ready");
        statusText.textContent = `BHRAMA ready · ${readyProvider.label}`;
      } else {
        statusText.textContent = "No AI provider configured — open BHRAMA settings";
      }
    } else {
      statusText.textContent = "BHRAMA workspace offline — start the server";
    }
  }

  void init();
})();
