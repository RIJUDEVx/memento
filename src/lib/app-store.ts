import {
  type ArchiveQuery,
  type Category,
  DEFAULT_QUERY,
  IDLE_SYNC_PROGRESS,
  type MediaItem,
  type Post,
  type QueryDescriptor,
  type SourceId,
  type SyncMeta,
  type SyncProgress,
} from "./types";

export interface CategoryDialogState {
  editing: Category | null;
  attachToPostId: string | null;
}

export interface MediaViewerState {
  items: MediaItem[];
  index: number;
}

export interface ToastState {
  id: number;
  kind: "info" | "success" | "error";
  message: string;
}

export interface AppState {
  ready: boolean;
  loadError: string | null;
  posts: Post[];
  categories: Category[];
  syncMeta: SyncMeta | null;
  queries: Partial<Record<SourceId, QueryDescriptor>>;
  progress: SyncProgress;
  query: ArchiveQuery;
  selectedPostId: string | null;
  dialog: CategoryDialogState | null;
  mediaViewer: MediaViewerState | null;
  toast: ToastState | null;
}

export function initialQueryForPath(_pathname = "/i/history"): ArchiveQuery {
  return { ...DEFAULT_QUERY };
}

export function initialState(_pathname = "/i/history"): AppState {
  return {
    ready: false,
    loadError: null,
    posts: [],
    categories: [],
    syncMeta: null,
    queries: {},
    progress: IDLE_SYNC_PROGRESS,
    query: initialQueryForPath(_pathname),
    selectedPostId: null,
    dialog: null,
    mediaViewer: null,
    toast: null,
  };
}

type Listener = () => void;

export interface AppStore {
  subscribe(listener: Listener): () => void;
  getSnapshot(): AppState;
  update(patch: Partial<AppState> | ((state: AppState) => Partial<AppState>)): void;
}

export function createAppStore(seed: AppState = initialState()): AppStore {
  let state = seed;
  const listeners = new Set<Listener>();
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => state,
    update(patch) {
      const next = typeof patch === "function" ? patch(state) : patch;
      let changed = false;
      for (const key of Object.keys(next) as (keyof AppState)[]) {
        if (!Object.is(next[key], state[key])) {
          changed = true;
          break;
        }
      }
      if (!changed) return;
      state = { ...state, ...next };
      for (const listener of listeners) listener();
    },
  };
}

export const appStore = createAppStore();

/** Merge returned posts into the in-memory list, replacing by id. */
export function mergePostLists(current: readonly Post[], incoming: readonly Post[]): Post[] {
  if (incoming.length === 0) return current as Post[];
  const byId = new Map(current.map((post) => [post.id, post]));
  for (const post of incoming) byId.set(post.id, post);
  return [...byId.values()];
}

export function hasActiveFilters(query: ArchiveQuery): boolean {
  return (
    query.category !== "all" ||
    query.search.trim() !== "" ||
    query.author !== "" ||
    query.media !== "any" ||
    query.removedOnly
  );
}

export function hasFacetFilters(query: ArchiveQuery): boolean {
  return (
    query.search.trim() !== "" || query.author !== "" || query.media !== "any" || query.removedOnly
  );
}
