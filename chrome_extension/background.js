chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(["bhramaUrl"], (settings) => {
    if (!settings.bhramaUrl) {
      chrome.storage.local.set({ bhramaUrl: "http://localhost:3000" });
    }
  });
});
