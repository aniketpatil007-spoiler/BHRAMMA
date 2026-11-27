# BHRAMA — Personal AI Assistant (Prototype & Concept Architecture)

> **BHRAMA** is an exploratory prototype for a privacy-first, multimodal personal AI assistant. It demonstrates how modern web capabilities (Next.js App Router, Document Picture-in-Picture, PostgreSQL/Drizzle, and browser extensions) can converge with local edge models (Ollama) and cloud AI providers into a cohesive, secure desktop-style assistant.

---

## 💡 Prototype Vision & Core Ideas

This repository embodies a collection of prototype ideas designed to address the privacy, security, and usability challenges of desktop AI assistants:

```mermaid
graph TD
    User([User / Workspace]) <--> UI[BHRAMA Assistant UI & Float PiP]
    ChromeExt[Chrome Companion Extension] -->|Send Context| UI
    
    subgraph Core Engine
        UI <--> Router[Agent Router & Permission Gate]
        Router <--> Agents[Agent Roster: Orchestrator, Research, Code, VLSI, GATE, Docs, Planner]
        Router <--> Memory[PostgreSQL / Memory & Session Store]
    end

    subgraph Multimodal & Tools
        Router <--> OCR[Local Tesseract OCR & PDF Reader]
        Router <--> Screen[Explicit Screen Analyzer]
        Router <--> Search[Tavily Search API]
        Router <--> Actions[Guarded Windows Action Allowlist]
    end

    subgraph LLM Providers
        Router <--> Ollama[Local Ollama: Offline & Private]
        Router <--> Cloud[Cloud Fallback: Gemini, OpenAI, OpenRouter, Groq]
    end
```

### 1. Privacy-First Local & Multi-Cloud Hybrid Engine
* **Idea:** Keep user data on-device whenever possible without sacrificing high-intelligence cloud fallbacks.
* **Implementation:** First-class support for local models via Ollama (e.g., `qwen3:4b`, `llama3`). When cloud intelligence is needed, requests seamlessly route or fail over through configured providers (OpenAI, Google Gemini, OpenRouter, Groq). API keys remain securely on the server and are never exposed to the client.

### 2. Multi-Agent Roster with Strict Permission Boundaries
* **Idea:** Instead of a monolithic prompt, dispatch queries to specialized sub-agents with least-privilege tool access.
* **Implementation:** Seven purpose-built agents with dedicated system prompts and constrained toolsets:
  * **Orchestrator:** Auto-routes user prompts to the most suitable domain agent.
  * **Research Agent:** Web search, fact synthesis, and activity citation.
  * **Code & Debug Agent:** Programming, debugging, and software architecture analysis.
  * **Electronics / VLSI / Embedded Agent:** Domain expertise in digital design, Verilog/VHDL, microcontrollers, and hardware debugging.
  * **GATE Tutor:** Structured preparation, conceptual clarity, and problem walkthroughs for competitive technical exams.
  * **File & Document Agent:** Deep context extraction from uploaded code, text, and PDF files.
  * **Automation Planner:** Multi-step workflow drafting and task staging.

### 3. Guarded Human-in-the-Loop Action Planner
* **Idea:** Prevent autonomous agents from executing unverified or destructive system operations.
* **Implementation:**
  * Strict classification: safe read operations run immediately, while high-impact actions (screen capture, app launching) require browser confirmation.
  * Destructive commands (shell scripts, file deletion, financial transactions, credentials) are strictly denied by design.
  * Multi-step plans generate structured steps with estimated risk levels (low/medium/high) that require explicit user approval before execution.

### 4. Multimodal Screen & Document Intelligence
* **Idea:** Real-time visual context and document understanding without continuous intrusive background surveillance.
* **Implementation:**
  * **On-Demand Screen Capture:** Screen analysis is strictly ephemeral and initiated by explicit user consent via the browser's native screen picker.
  * **Client-Side OCR:** Uses in-browser Tesseract.js so extracted image text never leaves the machine.
  * **Document Parsing:** Instant text extraction for PDFs, code files, and documents for RAG and chat analysis.

### 5. Floating Desktop Assistant (Document Picture-in-Picture)
* **Idea:** Deliver an always-on-top, persistent assistant widget without requiring heavy desktop runtimes (like Electron) or invasive background system daemons.
* **Implementation:** Employs the modern **Document Picture-in-Picture API** in Chromium browsers to pop the assistant into a compact, floating window that overlays other applications while remaining sandboxed.

### 6. Companion Chrome Extension
* **Idea:** Bring webpage context directly into the assistant in a single click.
* **Implementation:** A lightweight Manifest V3 companion extension (`chrome_extension/`) that extracts current-page summaries or selected text and hands them off to BHRAMA without tracking browsing history.

---

## 🚀 Future Prototype Roadmap

These conceptual ideas are slated for future iteration:
- [ ] **Native Desktop Shell / Sidecar:** Optional lightweight Rust/Tauri or PySide6 wrapper for native system tray integration and global hotkeys.
- [ ] **Semantic Vector Memory:** Integrating `pgvector` or local LanceDB for semantic search across conversations, notes, and extractions.
- [ ] **Real-Time Voice Assistant:** Bidirectional streaming audio with wake-word detection (e.g., Gemini Live API / WebRTC).
- [ ] **Local Model Fine-Tuning:** Custom LoRA adapters for engineering notes and personal knowledge management.

---

## 🛠️ Tech Stack

* **Framework:** Next.js 16 (App Router) + React 19 + TypeScript
* **Database & ORM:** PostgreSQL + Drizzle ORM
* **Styling:** Tailwind CSS (Dark Cyberpunk / Desktop HUD aesthetic)
* **AI Providers:** Ollama (Local), Google Gemini, OpenAI, OpenRouter, Groq
* **Tools & Multimodal:** Tesseract.js (Local OCR), PDF-Parse, Tavily API (Search), ElevenLabs (TTS)
* **Browser Extension:** Chrome Manifest V3

---

## 🏁 Quickstart / Running Locally

### Prerequisites
* Node.js 22+ (or supported Next.js 16 runtime)
* PostgreSQL instance
* (Optional) [Ollama](https://ollama.ai/) running locally: `ollama pull qwen3:4b`

### Steps
1. **Clone and install dependencies:**
   ```bash
   git clone https://github.com/aniketpatil007-spoiler/BHRAMA.git
   cd BHRAMA
   npm install
   ```

2. **Configure environment variables:**
   ```bash
   cp .env.example .env
   ```
   Edit `.env` to configure your `DATABASE_URL` and desired API keys (Ollama works out of the box with zero cloud keys).

3. **Initialize the database:**
   ```bash
   npx drizzle-kit push
   ```

4. **Start the development server:**
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000` in Chrome or Edge.

5. **(Optional) Load Chrome Extension:**
   * Open `chrome://extensions` in Google Chrome.
   * Enable **Developer mode** (top right).
   * Click **Load unpacked** and select the `chrome_extension/` directory.

---

## 📂 Repository Structure

```
BHRAMA/
├── chrome_extension/        # Companion Manifest V3 browser extension
│   ├── manifest.json
│   ├── popup.html / js / css
│   └── background.js / content.js
├── src/
│   ├── app/                 # Next.js App Router (Pages & API endpoints)
│   │   ├── api/
│   │   │   ├── actions/     # Safe desktop action allowlist & activity logs
│   │   │   ├── agent/       # Agent execution engine & plan management
│   │   │   ├── agents/      # Agent roster configuration CRUD
│   │   │   ├── chat/        # Multi-provider chat endpoint
│   │   │   ├── files/       # Document text & PDF extraction
│   │   │   ├── memories/    # User memory store
│   │   │   ├── search/      # Tavily search integration
│   │   │   ├── vision/      # Screenshot & image analysis
│   │   │   └── voice/       # ElevenLabs speech synthesis
│   │   ├── globals.css      # Dark desktop HUD styling
│   │   └── page.tsx         # Assistant client entry point
│   ├── components/          # UI components (Assistant app, Agents panel)
│   ├── db/                  # Drizzle ORM schema & database connection
│   └── lib/                 # Core logic (Agent engine, tools, OCR, providers)
├── .env.example             # Template for local & cloud provider keys
├── drizzle.config.json      # Drizzle kit configuration
└── package.json
```

---

## 🔒 Safety & Privacy Principles

1. **No Silent Surveillance:** Screen capture and file analysis always require explicit, per-action user consent.
2. **Local Inference First:** Ollama allows 100% offline, private usage without sending data to third parties.
3. **No Unrestricted Execution:** No arbitrary shell or command execution. Desktop actions use registered URL protocols with strict allowlists.
4. **Secret Isolation:** API keys are processed strictly in server-side Next.js route handlers and are never transmitted to client browsers.

---

## 📄 License

MIT License. Designed and developed as a personal AI assistant prototype.
