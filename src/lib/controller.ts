import { type AppState, type AppStore, mergePostLists } from "./app-store";
import { type PageResult, ROUTE_FOR_SOURCE, type RouteResult, type XRoute } from "./bridge";
import {
  cleanAuthorTerm,
  cleanDomainTerm,
  cleanList,
  derivePosts,
  isPinnedCategory,
  selectDerived,
} from "./categorize";
import { describeSyncError, graphqlErrors, syncSource } from "./sync";
import { parseTimelinePayload, timelineSource } from "./timeline";
import {
  type ArchiveQuery,
  type Category,
  CATEGORY_COLORS,
  type CategoryColor,
  EMPTY_SYNC_META,
  IDLE_SYNC_PROGRESS,
  type MediaItem,
  type Post,
  type PostContent,
  type QueryDescriptor,
  SOURCE_IDS,
  type SourceId,
  type SyncMeta,
  type SyncSourceMeta,
} from "./types";

export interface ArchiveBackend {
  allPosts(): Promise<Post[]>;
  merge(source: SourceId, tweets: readonly PostContent[], now: number): Promise<Post[]>;
  markRemoved(
    source: SourceId,
    seenIds: readonly string[],
    now: number,
    syncStartedAt?: number,
  ): Promise<Post[]>;
  toggleCategory(postId: string, categoryId: string, assigned: boolean): Promise<Post[]>;
  upsertCategory(category: Category): Promise<Category[]>;
  deleteCategory(id: string): Promise<Category[]>;
  loadCategories(): Promise<Category[]>;
  loadSyncMeta(): Promise<SyncMeta>;
  updateSyncMeta(source: SourceId, state: SyncSourceMeta): Promise<SyncMeta>;
}

export interface SyncBridge {
  fetchPage(query: QueryDescriptor): Promise<PageResult>;
  fetchRoute(route: XRoute): Promise<RouteResult>;
}

export interface CategoryInput {
  name: string;
  color: CategoryColor;
  keywords: string[];
  authors: string[];
  domains: string[];
  pinned?: boolean;
}

export interface ControllerOptions {
  store: AppStore;
  backend: ArchiveBackend;
  bridge?: SyncBridge;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  autoSync?: boolean;
  autoSyncStaleMs?: number;
  syncDelayMs?: number;
  openExternal?: (url: string) => void;
  newId?: () => string;
  /** Called after persisted post changes so other tabs can refresh. */
  onPostsChanged?: () => void;
}

export interface SyncOptions {
  /** Walk every page and detect removed bookmarks instead of stopping at known posts. */
  full?: boolean;
}

export interface ArchiveController {
  readonly store: AppStore;
  readonly canSync: boolean;
  init(): Promise<void>;
  sync(options?: SyncOptions): Promise<void>;
  cancelSync(): void;
  setQuery(patch: Partial<ArchiveQuery>): void;
  clearFilters(): void;
  showAllPosts(): void;
  selectPost(id: string | null): void;
  moveSelection(delta: number): void;
  openSelected(): void;
  copyLink(url: string): Promise<void>;
  openCategoryDialog(category?: Category | null, attachToPostId?: string | null): void;
  closeCategoryDialog(): void;
  openMediaViewer(items: readonly MediaItem[], index?: number): void;
  setMediaViewerIndex(index: number): void;
  closeMediaViewer(): void;
  saveCategory(input: CategoryInput): Promise<void>;
  deleteCategory(id: string): Promise<void>;
  togglePostCategory(postId: string, categoryId: string, assigned: boolean): Promise<void>;
  toggleCategoryPinned(category: Category): Promise<void>;
  dismissToast(): void;
  ingestContext(queries: Partial<Record<SourceId, QueryDescriptor>>): void;
  ingestPayload(payload: unknown): Promise<void>;
  dispose(): void;
}

const DEFAULT_STALE_MS = 60 * 60 * 1000;

function defaultId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function postUrl(post: Pick<Post, "id" | "author">): string {
  return `https://x.com/${encodeURIComponent(post.author.handle)}/status/${encodeURIComponent(post.id)}`;
}

export function createController(options: ControllerOptions): ArchiveController {
  const { store, backend, bridge } = options;
  const now = options.now ?? Date.now;
  const openExternal =
    options.openExternal ??
    ((url: string) => {
      window.open(url, "_blank", "noopener,noreferrer");
    });
  const newId = options.newId ?? defaultId;
  const autoSyncStaleMs = options.autoSyncStaleMs ?? DEFAULT_STALE_MS;

  let syncSignal: { aborted: boolean } | null = null;
  let toastSeq = 0;
  let toastTimer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;
  const embeddedSeeds: Partial<
    Record<
      SourceId,
      { ids: string[]; cursor: string | null; hadKnown: boolean; freshIds: string[] }
    >
  > = {};
  let visibleCache: {
    posts: readonly Post[];
    categories: readonly Category[];
    queryKey: string;
    ids: string[];
  } | null = null;

  const notifyPostsChanged = () => {
    try {
      options.onPostsChanged?.();
    } catch {
      // Another tab's refresh signal is best effort.
    }
  };

  const showToast = (kind: "info" | "success" | "error", message: string, duration = 3500) => {
    toastSeq += 1;
    const id = toastSeq;
    if (toastTimer) clearTimeout(toastTimer);
    store.update({ toast: { id, kind, message } });
    toastTimer = setTimeout(() => {
      if (store.getSnapshot().toast?.id === id) store.update({ toast: null });
    }, duration);
  };

  const ingestContext = (queries: Partial<Record<SourceId, QueryDescriptor>>) => {
    const existing = store.getSnapshot().queries;
    const next = { ...existing, ...queries };
    const changed = (Object.keys(queries) as SourceId[]).some(
      (source) => queries[source] && existing[source]?.id !== queries[source]?.id,
    );
    if (changed) store.update({ queries: next });
  };

  const ingestPayload = async (payload: unknown): Promise<void> => {
    const source = timelineSource(payload);
    if (!source) return;
    const parsed = parseTimelinePayload(payload);
    if (!parsed.recognized) return;
    const existing = embeddedSeeds[source];
    const ids = new Set(existing?.ids ?? []);
    const freshIds = new Set(existing?.freshIds ?? []);
    const activeKnown = new Set(
      store
        .getSnapshot()
        .posts.filter((post) => {
          const sourceState = post.sources[source];
          return sourceState && sourceState.removedAt === null;
        })
        .map((post) => post.id),
    );
    let hadKnown = existing?.hadKnown ?? false;
    for (const tweet of parsed.tweets) {
      ids.add(tweet.id);
      if (activeKnown.has(tweet.id)) {
        if (!freshIds.has(tweet.id)) hadKnown = true;
      } else {
        freshIds.add(tweet.id);
      }
    }
    for (const id of parsed.unparsedTweetIds) {
      ids.add(id);
      if (activeKnown.has(id) && !freshIds.has(id)) hadKnown = true;
    }
    if (parsed.unparsedEntries > 0 || graphqlErrors(payload) !== null) {
      delete embeddedSeeds[source];
    } else {
      embeddedSeeds[source] = {
        ids: [...ids],
        cursor: parsed.cursor ?? existing?.cursor ?? null,
        hadKnown,
        freshIds: [...freshIds],
      };
    }
    if (parsed.tweets.length === 0) return;
    try {
      const merged = await backend.merge(source, parsed.tweets, now());
      store.update((state) => ({ posts: mergePostLists(state.posts, merged) }));
      notifyPostsChanged();
    } catch {
      // Initial page data is best effort; sync reports its own errors.
    }
  };

  const ensureQuery = async (source: SourceId): Promise<QueryDescriptor | null> => {
    const existing = store.getSnapshot().queries[source];
    if (existing) return existing;
    if (!bridge) return null;
    const result = await bridge.fetchRoute(ROUTE_FOR_SOURCE[source]);
    if (!result.ok) return null;
    ingestContext(result.queries);
    for (const payload of result.payloads) await ingestPayload(payload);
    return store.getSnapshot().queries[source] ?? null;
  };

  const shouldAutoSync = (state: AppState, stamp: number): boolean => {
    if (state.posts.length === 0) return true;
    return SOURCE_IDS.some((source) => {
      const meta = state.syncMeta?.[source];
      return (
        !meta ||
        meta.lastSuccessAt === null ||
        Boolean(meta.lastError) ||
        stamp - meta.lastSuccessAt > autoSyncStaleMs
      );
    });
  };

  const sourceStateFromStore = (source: SourceId): SyncSourceMeta => {
    const meta = store.getSnapshot().syncMeta ?? EMPTY_SYNC_META;
    return { ...meta[source] };
  };

  const persistSourceState = async (source: SourceId, state: SyncSourceMeta): Promise<void> => {
    const meta = await backend.updateSyncMeta(source, state);
    store.update({ syncMeta: meta });
  };

  const recordSourceFailure = async (source: SourceId, state: SyncSourceMeta): Promise<void> => {
    const current = store.getSnapshot().syncMeta ?? EMPTY_SYNC_META;
    store.update({ syncMeta: { ...current, [source]: state } });
    try {
      const meta = await backend.updateSyncMeta(source, state);
      store.update({ syncMeta: meta });
    } catch {
      // Keep the local failure state visible even when storage cannot persist it.
    }
  };

  const sync = async (syncOptions: SyncOptions = {}): Promise<void> => {
    const initial = store.getSnapshot();
    if (initial.progress.running || !bridge || disposed) return;
    const signal = { aborted: false };
    syncSignal = signal;
    const errors: string[] = [];
    let syncedAny = false;
    let completedFull = false;
    let newPostsCount = 0;
    let cancelled = false;
    const requestedFull = Boolean(syncOptions.full);

    store.update({
      progress: {
        running: true,
        source: null,
        page: 0,
        found: 0,
        message: requestedFull ? "Starting full sync…" : "Checking for new bookmarks…",
      },
    });

    try {
      for (const source of SOURCE_IDS) {
        if (signal.aborted) {
          cancelled = true;
          break;
        }
        const label = "Bookmarks";
        let attemptAt: number | null = null;
        const previousComplete = sourceStateFromStore(source).complete;
        const snapshotPosts = store.getSnapshot().posts;
        const knownActive = new Set<string>();
        for (const post of snapshotPosts) {
          const sourceState = post.sources[source];
          if (sourceState && sourceState.removedAt === null) knownActive.add(post.id);
        }
        const useFull = requestedFull || knownActive.size === 0;
        store.update({
          progress: {
            running: true,
            source,
            page: 0,
            found: 0,
            message: useFull ? `Full syncing ${label}…` : `Checking ${label}…`,
          },
        });

        try {
          const query = await ensureQuery(source);
          if (signal.aborted) {
            cancelled = true;
            break;
          }
          if (!query) {
            const message = `Could not reach X's ${label} list. Reload x.com and try again.`;
            errors.push(message);
            await recordSourceFailure(source, {
              ...sourceStateFromStore(source),
              lastAttemptAt: now(),
              complete: false,
              lastError: message,
            });
            continue;
          }

          attemptAt = now();
          await persistSourceState(source, {
            ...sourceStateFromStore(source),
            lastAttemptAt: attemptAt,
            lastError: null,
          });

          const seed = embeddedSeeds[source];
          const knownForStop = requestedFull ? undefined : new Set(knownActive);
          // Posts added by ingestPayload during this page load must not cause
          // quick sync to stop before reading past an all-new first page.
          if (knownForStop && seed) {
            for (const id of seed.freshIds) knownForStop.delete(id);
          }
          const stopOnKnownIds = knownForStop && knownForStop.size > 0 ? knownForStop : undefined;
          if (seed) newPostsCount += seed.freshIds.length;

          let pendingMerged: Post[] | null = null;
          let syncPageCount = 0;
          const result = await syncSource({
            source,
            query,
            seed,
            stopOnKnownIds,
            signal,
            delayMs: options.syncDelayMs ?? 350,
            sleep: options.sleep,
            fetchPage: (request) =>
              bridge.fetchPage({ id: query.id, name: query.name, variables: request.variables }),
            onPage: async (tweets) => {
              for (const tweet of tweets) {
                if (!knownActive.has(tweet.id)) newPostsCount += 1;
              }
              const merged = await backend.merge(source, tweets, now());
              pendingMerged = merged;
              syncPageCount += 1;
              if (syncPageCount % 5 === 0) notifyPostsChanged();
            },
            onProgress: ({ page, found }) => {
              const current = store.getSnapshot().progress;
              if (!current.running) return;
              const merged = pendingMerged;
              pendingMerged = null;
              store.update((state) => ({
                posts: merged ? mergePostLists(state.posts, merged) : state.posts,
                progress: { ...current, page, found },
              }));
            },
          });

          if (signal.aborted || result.error === "Sync cancelled") {
            cancelled = true;
            await recordSourceFailure(source, {
              ...sourceStateFromStore(source),
              lastAttemptAt: attemptAt,
              complete: false,
              lastError: null,
            });
            break;
          }

          if (result.ok && result.complete) {
            const finishedAt = now();
            const removed = await backend.markRemoved(
              source,
              result.seenIds,
              finishedAt,
              attemptAt,
            );
            store.update((state) => ({ posts: mergePostLists(state.posts, removed) }));
            notifyPostsChanged();
            delete embeddedSeeds[source];
            await persistSourceState(source, {
              lastAttemptAt: attemptAt,
              lastSuccessAt: finishedAt,
              complete: true,
              lastError: null,
            });
            syncedAny = true;
            completedFull = true;
          } else if (result.ok && result.stoppedEarly) {
            const finishedAt = now();
            notifyPostsChanged();
            delete embeddedSeeds[source];
            await persistSourceState(source, {
              lastAttemptAt: attemptAt,
              lastSuccessAt: finishedAt,
              complete: previousComplete,
              lastError: null,
            });
            syncedAny = true;
          } else {
            const message = describeSyncError(result.status, result.error ?? "Sync failed");
            errors.push(message);
            await persistSourceState(source, {
              ...sourceStateFromStore(source),
              lastAttemptAt: attemptAt,
              complete: false,
              lastError: message,
            });
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : "Sync failed";
          errors.push(message);
          await recordSourceFailure(source, {
            ...sourceStateFromStore(source),
            lastAttemptAt: attemptAt ?? now(),
            complete: false,
            lastError: message,
          });
        }
      }
    } finally {
      syncSignal = null;
      if (!disposed) store.update({ progress: IDLE_SYNC_PROGRESS });
    }

    if (syncedAny && !cancelled) notifyPostsChanged();
    if (disposed) return;
    if (cancelled || signal.aborted) {
      showToast("info", "Sync stopped", 2500);
      return;
    }
    const count = store.getSnapshot().posts.length;
    if (errors.length > 0) {
      showToast("error", errors[0], 6500);
    } else if (completedFull) {
      showToast(
        "success",
        `Full sync complete — ${count} ${count === 1 ? "post" : "posts"} archived`,
      );
    } else if (syncedAny) {
      const message =
        newPostsCount > 0
          ? `Synced ${newPostsCount} new ${newPostsCount === 1 ? "post" : "posts"} — ${count} archived`
          : `Bookmarks up to date — ${count} ${count === 1 ? "post" : "posts"} archived`;
      showToast("success", message);
    }
  };

  const controller: ArchiveController = {
    store,
    canSync: Boolean(bridge),
    ingestContext,
    ingestPayload,

    async init() {
      try {
        const [posts, categories, syncMeta] = await Promise.all([
          backend.allPosts(),
          backend.loadCategories(),
          backend.loadSyncMeta(),
        ]);
        store.update({ posts, categories, syncMeta, ready: true, loadError: null });
      } catch (error) {
        store.update({
          ready: true,
          loadError: error instanceof Error ? error.message : "Could not open the local archive",
        });
        return;
      }
      const state = store.getSnapshot();
      if (options.autoSync && bridge && shouldAutoSync(state, now())) {
        void sync();
      }
    },

    sync,

    cancelSync() {
      if (syncSignal) syncSignal.aborted = true;
    },

    setQuery(patch) {
      const state = store.getSnapshot();
      store.update({ query: { ...state.query, ...patch }, selectedPostId: null });
    },

    clearFilters() {
      const state = store.getSnapshot();
      store.update({
        query: { ...state.query, search: "", author: "", media: "any", removedOnly: false },
        selectedPostId: null,
      });
    },

    showAllPosts() {
      const state = store.getSnapshot();
      store.update({
        query: { ...state.query, category: "all" },
        selectedPostId: null,
      });
    },

    selectPost(id) {
      store.update({ selectedPostId: id });
    },

    moveSelection(delta) {
      const state = store.getSnapshot();
      if (state.dialog || state.mediaViewer) return;
      const queryKey = JSON.stringify(state.query);
      if (
        !visibleCache ||
        visibleCache.posts !== state.posts ||
        visibleCache.categories !== state.categories ||
        visibleCache.queryKey !== queryKey
      ) {
        visibleCache = {
          posts: state.posts,
          categories: state.categories,
          queryKey,
          ids: selectDerived(derivePosts(state.posts, state.categories), state.query).map(
            (item) => item.post.id,
          ),
        };
      }
      const visible = visibleCache.ids;
      if (visible.length === 0) return;
      const current = state.selectedPostId ? visible.indexOf(state.selectedPostId) : -1;
      let next: number;
      if (current === -1) next = delta > 0 ? 0 : visible.length - 1;
      else next = Math.min(visible.length - 1, Math.max(0, current + delta));
      if (visible[next] !== state.selectedPostId) store.update({ selectedPostId: visible[next] });
    },

    openSelected() {
      const state = store.getSnapshot();
      const post = state.selectedPostId
        ? state.posts.find((item) => item.id === state.selectedPostId)
        : undefined;
      if (post) openExternal(postUrl(post));
    },

    async copyLink(url) {
      try {
        if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
        await navigator.clipboard.writeText(url);
        showToast("success", "Link copied");
      } catch {
        showToast("error", "Could not copy the link");
      }
    },

    openCategoryDialog(category = null, attachToPostId = null) {
      store.update({ dialog: { editing: category, attachToPostId } });
    },

    closeCategoryDialog() {
      store.update({ dialog: null });
    },

    openMediaViewer(items, index = 0) {
      if (items.length === 0) return;
      const clamped = Math.min(items.length - 1, Math.max(0, Math.trunc(index)));
      store.update({ mediaViewer: { items: items.slice(), index: clamped } });
    },

    setMediaViewerIndex(index) {
      store.update((state) => {
        const current = state.mediaViewer;
        if (!current || current.items.length === 0) return {};
        const length = current.items.length;
        const next = ((Math.trunc(index) % length) + length) % length;
        if (next === current.index) return {};
        return { mediaViewer: { ...current, index: next } };
      });
    },

    closeMediaViewer() {
      if (store.getSnapshot().mediaViewer) store.update({ mediaViewer: null });
    },

    async saveCategory(input) {
      const state = store.getSnapshot();
      const dialog = state.dialog;
      const name = input.name.trim();
      if (!name) return;
      const color = (CATEGORY_COLORS as readonly string[]).includes(input.color)
        ? input.color
        : "violet";
      const keywords = cleanList(input.keywords);
      const authors = cleanList(input.authors.map(cleanAuthorTerm));
      const domains = cleanList(input.domains.map(cleanDomainTerm));
      const editing = dialog?.editing ?? null;
      const base: Category = editing ?? {
        id: `cat-${newId()}`,
        name,
        color,
        keywords: [],
        authors: [],
        domains: [],
        createdAt: now(),
      };
      const category: Category = {
        ...base,
        name,
        color,
        keywords,
        authors,
        domains,
        pinned: input.pinned ?? base.pinned ?? false,
      };
      try {
        const categories = await backend.upsertCategory(category);
        store.update({ categories, dialog: null });
        showToast("success", editing ? "Category updated" : `Category “${category.name}” created`);
        if (dialog?.attachToPostId) {
          await controller.togglePostCategory(dialog.attachToPostId, category.id, true);
        }
      } catch (error) {
        showToast("error", error instanceof Error ? error.message : "Could not save that category");
      }
    },

    async deleteCategory(id) {
      const state = store.getSnapshot();
      try {
        const categories = await backend.deleteCategory(id);
        const query =
          state.query.category === id ? { ...state.query, category: "all" as const } : state.query;
        store.update({ categories, dialog: null, query });
        showToast("success", "Category deleted");
      } catch (error) {
        showToast(
          "error",
          error instanceof Error ? error.message : "Could not delete that category",
        );
      }
    },

    async toggleCategoryPinned(category) {
      const next: Category = { ...category, pinned: !isPinnedCategory(category) };
      try {
        const categories = await backend.upsertCategory(next);
        store.update({ categories });
        showToast(
          "success",
          next.pinned ? `Pinned “${next.name}” to Go-to` : `Unpinned “${next.name}”`,
        );
      } catch (error) {
        showToast(
          "error",
          error instanceof Error ? error.message : "Could not update that category",
        );
      }
    },

    async togglePostCategory(postId, categoryId, assigned) {
      try {
        const saved = await backend.toggleCategory(postId, categoryId, assigned);
        store.update((current) => ({ posts: mergePostLists(current.posts, saved) }));
        notifyPostsChanged();
      } catch (error) {
        showToast(
          "error",
          error instanceof Error ? error.message : "Could not save that category change",
        );
      }
    },

    dismissToast() {
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = null;
      store.update({ toast: null });
    },

    dispose() {
      disposed = true;
      if (syncSignal) syncSignal.aborted = true;
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = null;
    },
  };

  return controller;
}
