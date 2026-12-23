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
import { createHostToggle } from "@/lib/host-toggle";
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
    // Per-tab view switch: lets this tab peek at X's native History page
    // without changing the global enabled setting controlled by the popup.
    let tabShowsX = false;
    let disposed = false;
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

    let transitionTimer: ReturnType<typeof setTimeout> | null = null;
    let hostShown = false;
    let hostTransitionRaf = 0;
    const TRANSITION_MS = 180;

    const clearHostTransition = () => {
      if (transitionTimer) {
        clearTimeout(transitionTimer);
        transitionTimer = null;
      }
      if (hostTransitionRaf) {
        cancelAnimationFrame(hostTransitionRaf);
        hostTransitionRaf = 0;
      }
    };

    const reducedMotion = () =>
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const applyContainerBaseStyles = (container: HTMLElement) => {
      container.style.position = "fixed";
      container.style.inset = "0";
      container.style.width = "100vw";
      container.style.height = "100vh";
      container.style.zIndex = "2147483645";
      container.style.display = "block";
    };

    const hostToggle = createHostToggle({
      onToggle: () => {
        tabShowsX = !tabShowsX;
        syncRoute(true);
      },
    });

    const syncToggle = () => {
      if (!routeActive || !enabled || appStore.getSnapshot().mediaViewer !== null) {
        hostToggle.setState(false, false);
        return;
      }
      void waitForParsedDocument().then(() => {
        if (!disposed && routeActive && enabled && appStore.getSnapshot().mediaViewer === null) {
          hostToggle.setState(true, !tabShowsX);
        }
      });
    };

    let lastViewerOpen = appStore.getSnapshot().mediaViewer !== null;
    const stopViewer = appStore.subscribe(() => {
      const viewerOpen = appStore.getSnapshot().mediaViewer !== null;
      if (viewerOpen === lastViewerOpen) return;
      lastViewerOpen = viewerOpen;
      syncToggle();
    });

    const setHostVisible = (
      visible: boolean,
      options: { detach?: boolean; animate?: boolean } = {},
    ) => {
      if (!ui) return;
      const host = ui.shadowHost;
      // Style uiContainer inside the shadow root rather than shadowHost, because
      // WXT's shadow reset applies `:host { all: initial !important }`, which
      // would override normal inline opacity/visibility/transform on the host.
      const layer = ui.uiContainer;
      clearHostTransition();
      const shouldAnimate = Boolean(options.animate) && !reducedMotion();

      if (!visible) {
        detachWindowShortcuts?.();
        detachWindowShortcuts = null;
        if (options.detach) {
          hostShown = false;
          hostObserver?.disconnect();
          host.remove();
          return;
        }
        // Keep the overlay mounted while peeking at X on /i/history so scroll
        // position, decoded images, and virtualizer measurements survive intact.
        if (!document.body.contains(host)) document.body.prepend(host);
        applyContainerBaseStyles(layer);
        layer.style.pointerEvents = "none";
        if (!shouldAnimate || !hostShown) {
          hostShown = false;
          layer.style.transition = "";
          layer.style.opacity = "0";
          layer.style.transform = "none";
          layer.style.visibility = "hidden";
          return;
        }
        hostShown = false;
        layer.style.visibility = "visible";
        layer.style.opacity = "1";
        layer.style.transform = "translate3d(0, 0, 0)";
        layer.style.transition = `opacity ${TRANSITION_MS}ms cubic-bezier(0.22, 1, 0.36, 1), transform ${TRANSITION_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`;
        hostTransitionRaf = requestAnimationFrame(() => {
          hostTransitionRaf = 0;
          layer.style.opacity = "0";
          layer.style.transform = "translate3d(0, 8px, 0)";
        });
        transitionTimer = setTimeout(() => {
          transitionTimer = null;
          if (hostShown) return;
          layer.style.visibility = "hidden";
          layer.style.transform = "none";
          layer.style.transition = "";
        }, TRANSITION_MS + 30);
        return;
      }

      if (!document.body.contains(host)) document.body.prepend(host);
      applyContainerBaseStyles(layer);
      hostObserver?.observe(document, { childList: true });
      if (!detachWindowShortcuts) detachWindowShortcuts = installShortcuts(window, controller);
      layer.style.pointerEvents = "auto";
      layer.style.visibility = "visible";

      if (!shouldAnimate || hostShown) {
        hostShown = true;
        layer.style.transition = "";
        layer.style.opacity = "1";
        layer.style.transform = "none";
        injectEarlyHostStyles();
        return;
      }

      hostShown = true;
      layer.style.transition = "";
      layer.style.opacity = "0";
      layer.style.transform = "translate3d(0, 8px, 0)";
      hostTransitionRaf = requestAnimationFrame(() => {
        hostTransitionRaf = 0;
        layer.style.transition = `opacity ${TRANSITION_MS}ms cubic-bezier(0.22, 1, 0.36, 1), transform ${TRANSITION_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`;
        layer.style.opacity = "1";
        layer.style.transform = "translate3d(0, 0, 0)";
      });
      transitionTimer = setTimeout(() => {
        transitionTimer = null;
        if (!hostShown) return;
        // Clear transform after the transition so position:fixed dialogs and
        // popovers stay anchored to the viewport rather than this layer.
        layer.style.transform = "none";
        layer.style.transition = "";
        if (routeActive && enabled && !tabShowsX) injectEarlyHostStyles();
      }, TRANSITION_MS + 30);
    };

    const mount = async () => {
      if (mounted || mounting) return;
      mounting = true;
      try {
        await waitForParsedDocument();
        if (!enabled || !routeActive || tabShowsX) return;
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
            if (!routeActive || !enabled || !document.body) return;
            if (mounted && ui && !document.body.contains(ui.shadowHost)) {
              document.body.prepend(ui.shadowHost);
            }
            hostToggle.ensureAttached();
          });
          if (routeActive && enabled) hostObserver.observe(document, { childList: true });
        }
        ui.mount();
        mounted = true;
        setHostVisible(routeActive && enabled && !tabShowsX, { animate: false });
        syncToggle();
      } finally {
        mounting = false;
      }
    };

    const syncRoute = (animate = false) => {
      routeActive = isHistoryPath();
      if (!routeActive || !enabled) {
        controller.closeMediaViewer();
        removeEarlyHostStyles();
        setHostVisible(false, { detach: true });
        syncToggle();
        return;
      }
      if (tabShowsX) {
        controller.closeMediaViewer();
        removeEarlyHostStyles();
        setHostVisible(false, { detach: false, animate });
        syncToggle();
        return;
      }
      syncToggle();
      if (!animate) injectEarlyHostStyles();
      if (mounted) {
        setHostVisible(true, { animate });
        return;
      }
      injectEarlyHostStyles();
      void mount();
    };

    const stopSettings = onSettingsChanged((settings) => {
      if (!enabled && settings.enabled) tabShowsX = false;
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
      disposed = true;
      clearHostTransition();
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
      stopViewer();
      hostToggle.dispose();
      bridge.dispose();
      controller.dispose();
      tabChannel?.removeEventListener("message", onChannelMessage);
      tabChannel?.close();
    });
  },
});
