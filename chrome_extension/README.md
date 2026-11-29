# BHRAMA AI — Chrome Extension

A Manifest V3 assistant that connects to the BHRAMA workspace (default `http://localhost:3000`).

## Install

1. Start the BHRAMA workspace (`npm run dev` or the production build).
2. Open `chrome://extensions` → enable **Developer Mode** → **Load unpacked** → select this folder.

## Features

- **Floating assistant** — a small on-page button opens an expandable AI sidebar with chat, dark/light themes, and voice output.
- **Quick chat popup** — sign in, chat, and repeat actions without leaving any page.
- **Page tools** — summarize the current page, explain selected text, analyze the page, detect captured JavaScript errors, and analyze a user-approved screenshot.
- **Web search** — routes through the existing Tavily integration on the server.
- **Voice** — microphone input (Web Speech API) and spoken answers.
- **Account sync** — email/password sign-in against the same BHRAMA accounts as the website. Conversations save to your account from both surfaces.
- **Secure login handoff** — “Sign in the website” mints a one-time 90-second code and opens the workspace, which exchanges the code for its own session. Tokens are never shared between the two surfaces.
- **Intelligent Tab Insights** — optional monitoring of the active tab with a configurable interval (10s–2m), start/pause/stop controls, and Chrome notifications when the page changes meaningfully or new errors appear.

## Privacy

- **No API keys** are embedded in this extension. All AI, search, vision and auth calls go through the background service worker to your BHRAMA server, which owns the keys.
- The monitor only watches the **active tab, after you press Start**, with a visible indicator on the floating button.
- Captured context is limited to page title, URL and visible text. **Form fields, input values, cookies and passwords are never read** — by the monitor, the summarizer, or any other feature.
- Screenshot analysis only happens after you click it and approve the browser's screen picker; the image goes to the BHRAMA server's vision flow and is not stored.

## Notes

- Works best on Chromium-based browsers (Chrome, Edge).
- If the workspace moves, use **Workspace URL** in the popup to point the extension at it.
- Notifications require the user to have allowed Chrome notifications for the extension.
