import { defineBackground } from "wxt/utils/define-background";

import { createAgentBridge, isAgentStatusRequest } from "@/lib/agent-bridge";
import { createArchiveDb } from "@/lib/archive-db";
import { createArchiveService, isArchiveRequest } from "@/lib/archive-service";
import {
  hasPrunedBookmarksOnly,
  isStorageStatsRequest,
  loadCategories,
  loadSettings,
  loadSyncMeta,
  markPrunedBookmarksOnly,
  onSettingsChanged,
  readBrowserStorageStats,
  saveCategories,
  saveSyncMeta,
} from "@/lib/storage";

export default defineBackground(() => {
  const service = createArchiveService(
    createArchiveDb(),
    { load: loadCategories, save: saveCategories },
    { load: loadSyncMeta, save: saveSyncMeta },
  );

  const agentBridge = createAgentBridge({
    service,
    loadCategories,
    loadSyncMeta,
  });

  void loadSettings()
    .then((settings) => {
      agentBridge.setEnabled(settings.agentAccess);
    })
    .catch(() => {
      // Keep native bridge disabled if settings cannot be read.
    });

  onSettingsChanged((settings) => {
    agentBridge.setEnabled(settings.agentAccess);
  });

  // Finish the one-time bookmarks-only cleanup before answering archive requests.
  // The storage flag makes later service-worker wakes a no-op (no full archive scan).
  void (async () => {
    try {
      if (await hasPrunedBookmarksOnly()) return;
      await service.handle({ type: "archive:prune-legacy" });
      const meta = await loadSyncMeta();
      await saveSyncMeta({ bookmarks: meta.bookmarks });
      await markPrunedBookmarksOnly();
    } catch {
      // Retried on the next worker start; archive reads still work meanwhile.
    }
  })();

  chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
    if (isAgentStatusRequest(message)) {
      sendResponse({ ok: true, ...agentBridge.getStatus() });
      return false;
    }
    if (isStorageStatsRequest(message)) {
      void readBrowserStorageStats().then((stats) => sendResponse({ ok: true, ...stats }));
      return true;
    }
    if (!isArchiveRequest(message)) return false;
    void service.handle(message).then(sendResponse);
    return true;
  });

  chrome.action.onClicked.addListener(() => {
    void chrome.tabs.create({ url: "https://x.com/i/history" });
  });
});
