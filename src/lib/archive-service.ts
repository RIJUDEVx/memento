import type { ArchiveDb } from "./archive-db";
import {
  type Author,
  type Category,
  CATEGORY_COLORS,
  type LinkItem,
  type MediaItem,
  type Post,
  type PostContent,
  type PostMetrics,
  type QuotedPost,
  SOURCE_IDS,
  type SourceId,
  type SyncMeta,
  type SyncSourceMeta,
} from "./types";

export type ArchiveRequest =
  | { type: "archive:all" }
  | { type: "archive:merge"; source: SourceId; tweets: PostContent[]; now: number }
  | {
      type: "archive:mark-removed";
      source: SourceId;
      seenIds: string[];
      now: number;
      syncStartedAt?: number;
    }
  | { type: "archive:toggle-category"; postId: string; categoryId: string; assigned: boolean }
  | { type: "categories:upsert"; category: Category }
  | { type: "categories:delete"; id: string }
  | { type: "sync:set-source"; source: SourceId; state: SyncSourceMeta }
  | { type: "archive:prune-legacy" };

export type ArchiveResponse =
  | { ok: true; posts: Post[]; categories?: Category[]; syncMeta?: SyncMeta }
  | { ok: false; error: string };

export interface CategoryStore {
  load(): Promise<Category[]>;
  save(categories: readonly Category[]): Promise<void>;
}

export interface SyncMetaStore {
  load(): Promise<SyncMeta>;
  save(meta: SyncMeta): Promise<void>;
}

export interface ArchiveService {
  handle(request: ArchiveRequest): Promise<ArchiveResponse>;
}

const MAX_DATE_MS = 8_640_000_000_000_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSourceId(value: unknown): value is SourceId {
  return typeof value === "string" && (SOURCE_IDS as readonly string[]).includes(value);
}

function isTimestamp(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= MAX_DATE_MS;
}

function isNullableString(value: unknown): value is string | null {
  return typeof value === "string" || value === null;
}

function isNullableFiniteNumber(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isFinite(value));
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isAuthor(value: unknown): value is Author {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    typeof value.handle === "string" &&
    isNullableString(value.avatarUrl) &&
    typeof value.verified === "boolean"
  );
}

function isMediaItem(value: unknown): value is MediaItem {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    (value.kind === "photo" || value.kind === "video" || value.kind === "gif") &&
    typeof value.url === "string" &&
    isNullableString(value.alt) &&
    isNullableFiniteNumber(value.width) &&
    isNullableFiniteNumber(value.height) &&
    isNullableString(value.videoUrl) &&
    isNullableFiniteNumber(value.durationMs)
  );
}

function isLinkItem(value: unknown): value is LinkItem {
  return (
    isRecord(value) &&
    typeof value.url === "string" &&
    typeof value.display === "string" &&
    typeof value.short === "string"
  );
}

function isQuotedPost(value: unknown): value is QuotedPost {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    isAuthor(value.author) &&
    typeof value.text === "string" &&
    isTimestamp(value.createdAt) &&
    Array.isArray(value.media) &&
    value.media.every(isMediaItem) &&
    Array.isArray(value.links) &&
    value.links.every(isLinkItem)
  );
}

function isMetrics(value: unknown): value is PostMetrics {
  return (
    isRecord(value) &&
    typeof value.likes === "number" &&
    Number.isFinite(value.likes) &&
    typeof value.replies === "number" &&
    Number.isFinite(value.replies) &&
    typeof value.reposts === "number" &&
    Number.isFinite(value.reposts) &&
    typeof value.bookmarks === "number" &&
    Number.isFinite(value.bookmarks) &&
    isNullableFiniteNumber(value.views)
  );
}

export function isPostContent(value: unknown): value is PostContent {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    value.id.length > 0 &&
    isAuthor(value.author) &&
    typeof value.text === "string" &&
    isTimestamp(value.createdAt) &&
    isNullableString(value.lang) &&
    Array.isArray(value.media) &&
    value.media.every(isMediaItem) &&
    Array.isArray(value.links) &&
    value.links.every(isLinkItem) &&
    (value.quoted === null || isQuotedPost(value.quoted)) &&
    (value.metrics === null || isMetrics(value.metrics))
  );
}

export function isCategory(value: unknown): value is Category {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    value.id.length > 0 &&
    typeof value.name === "string" &&
    value.name.length > 0 &&
    typeof value.color === "string" &&
    (CATEGORY_COLORS as readonly string[]).includes(value.color) &&
    isStringArray(value.keywords) &&
    isStringArray(value.authors) &&
    isStringArray(value.domains) &&
    typeof value.createdAt === "number" &&
    Number.isFinite(value.createdAt) &&
    (value.pinned === undefined || typeof value.pinned === "boolean")
  );
}

export function isSyncSourceMeta(value: unknown): value is SyncSourceMeta {
  return (
    isRecord(value) &&
    (value.lastAttemptAt === null || isTimestamp(value.lastAttemptAt)) &&
    (value.lastSuccessAt === null || isTimestamp(value.lastSuccessAt)) &&
    typeof value.complete === "boolean" &&
    (value.lastError === null || typeof value.lastError === "string")
  );
}

export function isArchiveRequest(value: unknown): value is ArchiveRequest {
  if (!isRecord(value)) return false;
  switch (value.type) {
    case "archive:all":
      return true;
    case "archive:merge":
      return (
        isSourceId(value.source) &&
        Array.isArray(value.tweets) &&
        value.tweets.every(isPostContent) &&
        isTimestamp(value.now)
      );
    case "archive:mark-removed":
      return (
        isSourceId(value.source) &&
        Array.isArray(value.seenIds) &&
        value.seenIds.every((id) => typeof id === "string") &&
        isTimestamp(value.now) &&
        (value.syncStartedAt === undefined || isTimestamp(value.syncStartedAt))
      );
    case "archive:toggle-category":
      return (
        typeof value.postId === "string" &&
        value.postId.length > 0 &&
        typeof value.categoryId === "string" &&
        value.categoryId.length > 0 &&
        typeof value.assigned === "boolean"
      );
    case "categories:upsert":
      return isCategory(value.category);
    case "categories:delete":
      return typeof value.id === "string" && value.id.length > 0;
    case "sync:set-source":
      return isSourceId(value.source) && isSyncSourceMeta(value.state);
    case "archive:prune-legacy":
      return true;
    default:
      return false;
  }
}

async function execute(
  db: ArchiveDb,
  categoriesStore: CategoryStore,
  syncMetaStore: SyncMetaStore,
  request: ArchiveRequest,
): Promise<ArchiveResponse> {
  switch (request.type) {
    case "archive:all":
      return { ok: true, posts: await db.all() };
    case "archive:merge":
      return { ok: true, posts: await db.merge(request.source, request.tweets, request.now) };
    case "archive:mark-removed":
      return {
        ok: true,
        posts: await db.markRemoved(
          request.source,
          request.seenIds,
          request.now,
          request.syncStartedAt,
        ),
      };
    case "archive:toggle-category":
      return {
        ok: true,
        posts: [
          await db.toggleCategory(request.postId, request.categoryId, request.assigned, Date.now()),
        ],
      };
    case "categories:upsert": {
      const current = await categoriesStore.load();
      const exists = current.some((category) => category.id === request.category.id);
      const next = exists
        ? current.map((category) =>
            category.id === request.category.id ? request.category : category,
          )
        : [...current, request.category];
      await categoriesStore.save(next);
      return { ok: true, posts: [], categories: next };
    }
    case "categories:delete": {
      const current = await categoriesStore.load();
      const next = current.filter((category) => category.id !== request.id);
      await categoriesStore.save(next);
      return { ok: true, posts: [], categories: next };
    }
    case "sync:set-source": {
      const current = await syncMetaStore.load();
      const next: SyncMeta = { ...current, [request.source]: request.state };
      await syncMetaStore.save(next);
      return { ok: true, posts: [], syncMeta: next };
    }
    case "archive:prune-legacy": {
      await db.pruneLegacy();
      return { ok: true, posts: [] };
    }
  }
}

/**
 * Serialize every archive operation in the background worker. IndexedDB
 * transactions also serialize overlapping writes, while the queue makes the
 * chrome.storage read-modify-write for categories atomic across tabs.
 */
export function createArchiveService(
  db: ArchiveDb,
  categories: CategoryStore,
  syncMeta: SyncMetaStore,
): ArchiveService {
  let tail: Promise<unknown> = Promise.resolve();
  const run = <T>(task: () => Promise<T>): Promise<T> => {
    const result = tail.then(task, task);
    tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  };

  return {
    handle(request) {
      return run(async () => {
        try {
          return await execute(db, categories, syncMeta, request);
        } catch (error) {
          return {
            ok: false as const,
            error: error instanceof Error ? error.message : "Archive request failed",
          };
        }
      });
    },
  };
}
