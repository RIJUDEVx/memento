import { defineBackground } from "wxt/utils/define-background";

import { createArchiveDb } from "@/lib/archive-db";
import { createArchiveService, isArchiveRequest } from "@/lib/archive-service";
import { loadCategories, loadSyncMeta, saveCategories, saveSyncMeta } from "@/lib/storage";

export default defineBackground(() => {
  const service = createArchiveService(
    createArchiveDb(),
    { load: loadCategories, save: saveCategories },
    { load: loadSyncMeta, save: saveSyncMeta },
  );

  chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
    if (!isArchiveRequest(message)) return false;
    void service.handle(message).then(sendResponse);
    return true;
  });

  chrome.action.onClicked.addListener(() => {
    void chrome.tabs.create({ url: "https://x.com/i/history" });
  });
});
