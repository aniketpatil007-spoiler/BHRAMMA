# BHRAMA Chrome Companion

Load this directory through `chrome://extensions` → Developer Mode → **Load unpacked**.

Opening the popup reads only browser tab metadata (title and URL). It requests selected text only after **Explain selected text**, and a short page-text excerpt only after **Summarize** or **Ask about it**. It opens the configured BHRAMA URL with a prefilled prompt. Review the prompt in BHRAMA before sending it to any AI provider. The extension does not run an always-on content script, make background network requests, or silently transmit page data.

The default workspace URL is `http://localhost:3000`; change it in the popup if your local BHRAMA workspace uses another address. Browser-internal pages may not allow page-context access.
