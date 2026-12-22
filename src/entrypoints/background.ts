import { defineBackground } from "wxt/utils/define-background";

import { createArchiveDb } from "@/lib/archive-db";
import { handleArchiveRequest, isArchiveRequest } from "@/lib/archive-service";

export default defineBackground(() => {
  const db = createArchiveDb();

  chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
    if (!isArchiveRequest(message)) return false;
    void handleArchiveRequest(db, message).then(sendResponse);
    return true;
  });

  chrome.action.onClicked.addListener(() => {
    void chrome.tabs.create({ url: "https://x.com/i/history" });
  });
});
