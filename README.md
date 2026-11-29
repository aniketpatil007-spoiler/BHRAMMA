# BHRAMA — Personal AI Assistant

BHRAMA is a privacy-conscious personal assistant workspace built for this repository's Next.js App Router + PostgreSQL/Drizzle runtime. It brings provider-based chat, conversation history, searchable memories, web search, browser voice controls, screen analysis, document reading, a guarded action planner, and a companion Chrome extension into one dark desktop-style interface.

> **Runtime note:** This project started as a Next.js/PostgreSQL starter, not a Windows/PySide6 desktop repository. This implementation preserves that working stack. It is a browser application, not a packaged Windows executable; browser sandbox rules prevent silent system-tray access, global hotkeys outside the page, or arbitrary process/file-system control. In supported Chrome/Edge browsers, the **Float** control opens a Document Picture-in-Picture assistant that stays above other windows. It does not continuously inspect the screen; screen analysis always requires a separate user confirmation. Desktop actions are explicit, allowlisted handoffs to registered Windows URL handlers and are logged. No shell command is executed by the web app.

## Run locally

1. Use Node.js 22 (or a current supported Next.js 16 runtime).
2. Copy `.env.example` to `.env` and set `DATABASE_URL` plus any provider keys you want to use. Secrets are read only by server routes and never returned to the browser. In hosted previews where `.env` may be regenerated, put long-lived secrets in `.env.local` — Next.js loads it too, and it is git-ignored.
3. Start Ollama locally and pull a model, e.g. `ollama pull qwen3:4b`.
4. Install dependencies with `npm install`, apply the Drizzle schema with `npx drizzle-kit push`, then run `npm run dev`.
5. Open `http://localhost:3000`.

Without cloud API keys, the app remains usable with Ollama when it is running. Missing providers display **Not configured** instead of crashing. Set `TAVILY_API_KEY` for search and `ELEVENLABS_API_KEY` for server-side ElevenLabs speech. Browser speech recognition and speech synthesis are used when supported by the browser.

## Providers and safety

- Chat supports Ollama, OpenRouter, OpenAI, Gemini, and Groq using server-side environment variables. OpenRouter keys use `OPENROUTER_API_KEY` and the OpenRouter chat-completions endpoint.
- Optional fallback tries configured providers in the selected order; keys are never included in API responses or activity logs.
- Tavily search, PDF extraction, and ElevenLabs requests are server routes.
- Screen capture only begins after an explicit confirmation and the browser's own screen-share selection. Images are not stored. Cloud providers may receive a screenshot only when selected.
- File analysis is initiated by the user through the file picker. Text/code and PDF files are supported; extracted text is sent to a model only when the user asks BHRAMA to analyze it.
- **Extract text** reads text from a screen capture, an uploaded image (local OCR via Tesseract, which never uploads the image), or a PDF/code/text document. Results are editable and can be copied, downloaded, saved to PostgreSQL, saved to memory, or sent to chat. Scanned/image-only PDFs have no text layer — capture them with the Screen source instead.
- Destructive/admin actions are never run. The action planner requires confirmation and only offers allowlisted app handoffs; the browser may still ask the OS for permission or lack a matching app handler.

## Agents & automation

BHRAMA runs a real tool-calling agent loop rather than manual toggles.

- **Roster:** seven configurable agents — Orchestrator (auto-routing), Research, Code & Debug, Electronics/VLSI/Embedded, GATE Tutor, File & Document, and Automation Planner. Each has its own instructions, can be enabled or disabled, set as default, and granted a specific tool set. Agents cannot escalate their own permissions: a tool that is not granted is never offered to the model.
- **Tools:** `web_search`, `memory_search`, `memory_save`, `activity_read`, `document_context`, `create_plan`, `screen_analysis`, `launch_app`. Function calling is implemented for OpenAI-compatible providers (OpenRouter/OpenAI/Groq), Ollama, and Gemini (`functionDeclarations`/`functionResponse`).
- **Permission manager:** every call is classified before running. Safe tools execute immediately and are logged; `screen_analysis` and `launch_app` produce an approval request you must accept in the browser; destructive actions (file deletion, formatting, shell commands, passwords, payments, account or security changes) are always refused.
- **Planner:** `create_plan` saves a 2–6 step plan to PostgreSQL with a risk level (low/medium/high, judged on the tools the model actually requested). Plans cannot execute until you approve them, and approval-gated or user-only steps are reported rather than run.
- **Agent mode** is on by default in the composer; each reply shows a tool trace of what was called and its outcome. Turn it off for plain chat with manual tools.

## Accounts & sync

BHRAMA has a built-in account system (this codebase has no Firebase project or credentials, so a Firebase swap-in is a later option):

- **Auth**: `POST /api/auth` with `{action: "register"|"login"|"logout"}`, `GET /api/auth/me`. Passwords are scrypt-hashed in PostgreSQL; sessions are 30-day bearer tokens stored only as SHA-256 hashes.
- **Scoping**: conversations, memories, extractions, plans and activity are per-user (legacy/anonymous rows stay visible to their creator after sign-in).
- **Handoff**: the extension calls `POST /api/auth/handoff` to mint a one-time 90-second code, opens the workspace with `?bhrama_code=…`, and the workspace exchanges it via `POST /api/auth/exchange` for its own session. Tokens are never shared between surfaces; codes are single-use and expire after 90 seconds.

## Chrome extension

`chrome_extension/` is a full Manifest V3 assistant (see its README): floating on-page sidebar with chat, themes and voice; quick-chat popup; page summarize/analyze/selection/code-error tools; user-approved screenshot analysis; Tavily web search; account sign-in; secure website handoff; dashboard link; and an optional **Tab Insights** monitor (configurable interval, start/pause/stop, notifications) that only watches the active tab after explicit start and never reads form fields or passwords. No API keys live in the extension — everything routes through the background service worker to the BHRAMA server.

## Useful routes

- `GET /api/health` — PostgreSQL health
- `GET /api/status` — provider readiness, with no secret values
- `POST /api/chat` — provider chat with persisted history
- `POST /api/search` — Tavily search
- `GET/POST/DELETE /api/memories` — user-owned memory CRUD
- `GET/DELETE /api/conversations` — recent conversations / clear history
- `POST /api/vision` — user-confirmed screenshot analysis
- `POST /api/files` — text/PDF extraction for a user-selected file
- `GET/POST/DELETE /api/extractions` — saved extracted text
- `POST /api/agent` — agent turn with tool calling, traces and approval requests
- `GET/POST /api/agents` — agent roster configuration
- `GET/DELETE /api/agent/plans`, `GET/POST/DELETE /api/agent/plans/[id]` — plan list, approve, execute
- `POST /api/voice` — ElevenLabs speech audio
- `POST /api/actions` — safe allowlist and activity logging

## Verification

The app is type-checked and production-built as part of the project validation. Provider integrations require their corresponding environment secrets and live provider services for end-to-end verification; the API status screen makes those dependencies explicit.
