import { createRoot, type Root } from "react-dom/client";
import { createShadowRootUi } from "wxt/utils/content-script-ui/shadow-root";
import { defineContentScript } from "wxt/utils/define-content-script";

import App from "@/components/App";
import { appStore, initialQueryForPath } from "@/lib/app-store";
import {
  archiveAll,
  archiveMarkRemoved,
  archiveMerge,
  archiveSetCategories,
} from "@/lib/archive-client";
import { createBridgeClient } from "@/lib/bridge-client";
import { type ArchiveBackend, createController } from "@/lib/controller";
import {
  injectEarlyHostStyles,
  isHistoryPath,
  patchHistory,
  removeEarlyHostStyles,
} from "@/lib/host";
import { installShortcuts } from "@/lib/shortcuts";
import { loadCategories, loadSyncMeta, saveCategories, saveSyncMeta } from "@/lib/storage";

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
    patchHistory();
    if (isHistoryPath()) injectEarlyHostStyles();

    const bridge = createBridgeClient();
    const backend: ArchiveBackend = {
      allPosts: archiveAll,
      merge: (source, tweets, now) => archiveMerge(source, tweets, now),
      markRemoved: (source, seenIds, now) => archiveMarkRemoved(source, seenIds, now),
      setCategories: (postId, manual, hidden) => archiveSetCategories(postId, manual, hidden),
      loadCategories,
      saveCategories,
      loadSyncMeta,
      saveSyncMeta,
    };
    const controller = createController({
      store: appStore,
      backend,
      bridge: {
        fetchPage: (query) => bridge.fetchPage(query),
        fetchRoute: (route) => bridge.fetchRoute(route),
      },
      autoSync: true,
    });

    let ui:
      | Awaited<ReturnType<typeof createShadowRootUi<{ root: Root; dispose: () => void }>>>
      | undefined;
    let mounted = false;
    let mounting = false;
    let routeActive = isHistoryPath();
    let initStarted: Promise<void> | null = null;
    let initialised = false;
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

    const mount = async () => {
      if (mounted || mounting) return;
      mounting = true;
      try {
        await waitForParsedDocument();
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
              const stopWindow = installShortcuts(window, controller);
              requestAnimationFrame(() => {
                shadow.querySelector<HTMLElement>(".memento-root")?.focus();
              });
              return {
                root,
                dispose: () => {
                  stopShadow();
                  stopWindow();
                },
              };
            },
            onRemove: (value) => {
              value?.dispose();
              value?.root.unmount();
            },
          });
          new MutationObserver(() => {
            if (mounted && routeActive && ui && !document.body.contains(ui.shadowHost)) {
              document.body.prepend(ui.shadowHost);
            }
          }).observe(document, { childList: true, subtree: true });
        }
        ui.mount();
        mounted = true;
        setHostVisible(routeActive);
      } finally {
        mounting = false;
      }
    };

    const setHostVisible = (visible: boolean) => {
      if (!ui) return;
      if (!visible) {
        // WXT's shadow host rule keeps the element laid out even when an inline
        // `display: none` is set, so detach it while another X page is active.
        ui.shadowHost.remove();
        return;
      }
      if (!document.body.contains(ui.shadowHost)) document.body.prepend(ui.shadowHost);
    };

    const syncRoute = () => {
      routeActive = isHistoryPath();
      if (!routeActive) {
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

    window.addEventListener("memento:navigate", syncRoute);
    syncRoute();

    ctx.onInvalidated(() => {
      window.removeEventListener("memento:navigate", syncRoute);
      stopBridge();
      bridge.dispose();
      controller.dispose();
    });
  },
});
