chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.type !== "BHRAMA_GET_PAGE_CONTEXT") return false;

  const selection = window.getSelection()?.toString().trim() || "";
  const includePageText = message.includePageText === true;
  const pageText = includePageText
    ? document.body?.innerText?.replace(/\n{3,}/g, "\n\n").trim().slice(0, 7000) || ""
    : "";
  sendResponse({
    title: document.title || "Untitled page",
    url: window.location.href,
    selection: selection.slice(0, 4000),
    pageText,
  });
  return false;
});
