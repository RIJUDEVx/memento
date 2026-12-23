import { createRoot, type Root } from "react-dom/client";
import { createShadowRootUi } from "wxt/utils/content-script-ui/shadow-root";
import { defineContentScript } from "wxt/utils/define-content-script";

import App from "@/components/App";
import { appStore, initialQueryForPath } from "@/lib/app-store";
import {
  archiveAll,
  archiveDeleteCategory,
  archiveMarkRemoved,
  archiveMerge,
  archiveSetSyncSource,
  archiveToggleCategory,
  archiveUpsertCategory,
} from "@/lib/archive-client";
import { createBridgeClient } from "@/lib/bridge-client";
import { type ArchiveBackend, createController } from "@/lib/controller";
import { injectEarlyHostStyles, isHistoryPath, removeEarlyHostStyles } from "@/lib/host";
import { installShortcuts } from "@/lib/shortcuts";
import {
  loadCategories,
  loadSettings,
  loadSyncMeta,
  onArchiveStorageChanged,
  onSettingsChanged,
} from "@/lib/storage";
import "@/styles/fonts.css";
import "@/styles/app.css";

async function waitForParsedDocument(): Promise<void> {
  if (document.readyState !== "loading") return;
  await new Promise<void>((resolve) => {
    document.addEventListener("DOMContentLoaded", () => resolve(), { once: true });
  });
}

export default defineContentScript({
  matches: ["https://x.com/*", "https://twitter.com/*"],
  cssInjectionMode: "ui",
  runAt: "document_start",
  main(ctx) {
    let routeActive = isHistoryPath();
    let enabled = true;
    if (routeActive) injectEarlyHostStyles();

    const bridge = createBridgeClient();
    const backend: ArchiveBackend = {
      allPosts: archiveAll,
      merge: (source, tweets, now) => archiveMerge(source, tweets, now),
      markRemoved: (source, seenIds, now, syncStartedAt) =>
        archiveMarkRemoved(source, seenIds, now, syncStartedAt),
      toggleCategory: (postId, categoryId, assigned) =>
        archiveToggleCategory(postId, categoryId, assigned),
      upsertCategory: (category) => archiveUpsertCategory(category),
      deleteCategory: (id) => archiveDeleteCategory(id),
      loadCategories,
      loadSyncMeta,
      updateSyncMeta: (source, state) => archiveSetSyncSource(source, state),
    };

    const tabChannel =
      typeof BroadcastChannel === "function" ? new BroadcastChannel("memento-tabs") : null;
    let initialised = false;
    let refreshInFlight = false;
    let refreshQueued = false;

    const refreshFromArchive = async (): Promise<void> => {
      if (!initialised) return;
      if (refreshInFlight) {
        refreshQueued = true;
        return;
      }
      refreshInFlight = true;
      try {
        const posts = await archiveAll();
        appStore.update({ posts });
      } catch {
        // Another tab's notification is best effort; this tab keeps its copy.
      } finally {
        refreshInFlight = false;
        if (refreshQueued) {
          refreshQueued = false;
          void refreshFromArchive();
        }
      }
    };

    const onChannelMessage = (event: MessageEvent) => {
      const data = event.data as { type?: unknown } | null;
      if (data?.type === "posts-changed") void refreshFromArchive();
    };
    tabChannel?.addEventListener("message", onChannelMessage);

    const controller = createController({
      store: appStore,
      backend,
      bridge: {
        fetchPage: (query) => bridge.fetchPage(query),
        fetchRoute: (route) => bridge.fetchRoute(route),
      },
      autoSync: true,
      onPostsChanged: () => tabChannel?.postMessage({ type: "posts-changed" }),
    });

    const stopStorage = onArchiveStorageChanged((change) => {
      appStore.update((state) => {
        const next: Partial<typeof state> = {};
        if (change.categories) {
          const categories = change.categories;
          next.categories = categories;
          const active = state.query.category;
          const missing =
            active !== "all" &&
            active !== "uncategorized" &&
            !categories.some((category) => category.id === active);
          if (missing) next.query = { ...state.query, category: "all" };
        }
        if (change.sync) next.syncMeta = change.sync;
        return next;
      });
    });

    let ui:
      | Awaited<ReturnType<typeof createShadowRootUi<{ root: Root; dispose: () => void }>>>
      | undefined;
    let hostObserver: MutationObserver | null = null;
    let mounted = false;
    let mounting = false;
    let initStarted: Promise<void> | null = null;
    let detachWindowShortcuts: (() => void) | null = null;
    const queuedPayloads: unknown[] = [];

    const ingest = (payload: unknown) => {
      if (!initialised) {
        queuedPayloads.push(payload);
        return;
      }
      void controller.ingestPayload(payload);
    };

    const stopBridge = bridge.onMessage((message) => {
      if (message.type === "context") controller.ingestContext(message.queries);
      else if (message.type === "timeline-data") ingest(message.payload);
      else if (message.type === "navigate") syncRoute();
    });

    const startArchive = () => {
      if (initStarted) return initStarted;
      appStore.update({ query: initialQueryForPath(location.pathname) });
      initStarted = controller.init().then(() => {
        initialised = true;
        for (const payload of queuedPayloads.splice(0)) void controller.ingestPayload(payload);
      });
      return initStarted;
    };

    const setHostVisible = (visible: boolean) => {
      if (!ui) return;
      if (!visible) {
        // WXT's shadow host rule keeps the element laid out even when an inline
        // `display: none` is set, so detach it while another X page is active.
        detachWindowShortcuts?.();
        detachWindowShortcuts = null;
        hostObserver?.disconnect();
        ui.shadowHost.remove();
        return;
      }
      if (!document.body.contains(ui.shadowHost)) document.body.prepend(ui.shadowHost);
      hostObserver?.observe(document, { childList: true });
      if (!detachWindowShortcuts) detachWindowShortcuts = installShortcuts(window, controller);
    };

    const mount = async () => {
      if (mounted || mounting) return;
      mounting = true;
      try {
        await waitForParsedDocument();
        if (!enabled || !routeActive) return;
        void startArchive();
        if (!ui) {
          ui = await createShadowRootUi<{ root: Root; dispose: () => void }>(ctx, {
            name: "memento-ui",
            position: "inline",
            anchor: "body",
            append: "first",
            isolateEvents: true,
            onMount: (container, shadow) => {
              const root = createRoot(container);
              root.render(<App controller={controller} />);
              // Events inside the isolated shadow root never reach window, and
              // clicks on plain text can drop focus back to the page body.
              const stopShadow = installShortcuts(shadow, controller);
              detachWindowShortcuts = installShortcuts(window, controller);
              requestAnimationFrame(() => {
                shadow.querySelector<HTMLElement>(".memento-root")?.focus();
              });
              return {
                root,
                dispose: () => {
                  stopShadow();
                  detachWindowShortcuts?.();
                  detachWindowShortcuts = null;
                },
              };
            },
            onRemove: (value) => {
              value?.dispose();
              value?.root.unmount();
            },
          });
          hostObserver = new MutationObserver(() => {
            if (
              mounted &&
              enabled &&
              routeActive &&
              ui &&
              document.body &&
              !document.body.contains(ui.shadowHost)
            ) {
              document.body.prepend(ui.shadowHost);
            }
          });
          if (routeActive && enabled) hostObserver.observe(document, { childList: true });
        }
        ui.mount();
        mounted = true;
        setHostVisible(routeActive && enabled);
      } finally {
        mounting = false;
      }
    };

    const syncRoute = () => {
      routeActive = isHistoryPath();
      if (!enabled || !routeActive) {
        removeEarlyHostStyles();
        setHostVisible(false);
        return;
      }
      injectEarlyHostStyles();
      if (mounted) {
        setHostVisible(true);
        return;
      }
      void mount();
    };

    const stopSettings = onSettingsChanged((settings) => {
      enabled = settings.enabled;
      syncRoute();
    });
    void loadSettings()
      .then((settings) => {
        enabled = settings.enabled;
        syncRoute();
      })
      .catch(() => {
        // Storage unavailable: keep the app on so the archive stays reachable.
      });

    syncRoute();

    ctx.onInvalidated(() => {
      hostObserver?.disconnect();
      hostObserver = null;
      mounted = false;
      routeActive = false;
      detachWindowShortcuts?.();
      detachWindowShortcuts = null;
      removeEarlyHostStyles();
      stopBridge();
      stopStorage();
      stopSettings();
      bridge.dispose();
      controller.dispose();
      tabChannel?.removeEventListener("message", onChannelMessage);
      tabChannel?.close();
    });
  },
});
