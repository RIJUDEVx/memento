import { parseTimelinePayload } from "./timeline";
import type { PostContent, QueryDescriptor, SourceId } from "./types";

export interface SyncPageRequest {
  source: SourceId;
  query: QueryDescriptor;
  variables: Record<string, unknown>;
  cursor: string | null;
}

export type PageFetchResult =
  { ok: true; payload: unknown } | { ok: false; status: number; error: string };

export interface SyncProgressUpdate {
  page: number;
  found: number;
}

export interface SyncSourceOptions {
  source: SourceId;
  query: QueryDescriptor;
  fetchPage: (request: SyncPageRequest) => Promise<PageFetchResult>;
  onPage?: (tweets: PostContent[]) => void | Promise<void>;
  onProgress?: (progress: SyncProgressUpdate) => void;
  signal?: { aborted: boolean };
  maxPages?: number;
  delayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export interface SyncSourceResult {
  ok: boolean;
  status: number;
  error: string | null;
  seenIds: string[];
  pages: number;
  complete: boolean;
}

const DEFAULT_MAX_PAGES = 400;
const DEFAULT_DELAY_MS = 350;
const RETRYABLE = new Set([429, 500, 502, 503, 504]);

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function graphqlErrors(payload: unknown): string | null {
  if (typeof payload !== "object" || payload === null) return null;
  const errors = (payload as { errors?: unknown }).errors;
  if (!Array.isArray(errors) || errors.length === 0) return null;
  const messages = errors
    .map((error) =>
      typeof error === "object" &&
      error !== null &&
      typeof (error as { message?: unknown }).message === "string"
        ? (error as { message: string }).message
        : null,
    )
    .filter((message): message is string => message !== null);
  return messages.length > 0 ? messages.join("; ") : "X returned an error";
}

function initialCursor(query: QueryDescriptor): string | null {
  const cursor = query.variables.cursor;
  return typeof cursor === "string" && cursor ? cursor : null;
}

/** Paginate one History source until X runs out of pages, retrying a transient failure once. */
export async function syncSource(options: SyncSourceOptions): Promise<SyncSourceResult> {
  const {
    source,
    query,
    fetchPage,
    onPage,
    onProgress,
    signal,
    maxPages = DEFAULT_MAX_PAGES,
    delayMs = DEFAULT_DELAY_MS,
    sleep = defaultSleep,
  } = options;

  const seenIds = new Set<string>();
  const seenCursors = new Set<string>();
  let cursor: string | null = initialCursor(query);
  let pages = 0;
  let complete = false;

  for (let page = 1; page <= maxPages; page += 1) {
    if (signal?.aborted) {
      return {
        ok: false,
        status: 0,
        error: "Sync cancelled",
        seenIds: [...seenIds],
        pages,
        complete: false,
      };
    }
    const cursorKey = cursor ?? "first";
    if (seenCursors.has(cursorKey)) {
      complete = true;
      break;
    }
    seenCursors.add(cursorKey);
    if (page > 1 && delayMs > 0) await sleep(delayMs);

    const variables = { ...query.variables, cursor };
    let result = await fetchPage({ source, query, variables, cursor });
    if (!result.ok && RETRYABLE.has(result.status)) {
      if (signal?.aborted) {
        return {
          ok: false,
          status: 0,
          error: "Sync cancelled",
          seenIds: [...seenIds],
          pages,
          complete: false,
        };
      }
      await sleep(1500);
      result = await fetchPage({ source, query, variables, cursor });
    }
    if (!result.ok) {
      return {
        ok: false,
        status: result.status,
        error: result.error,
        seenIds: [...seenIds],
        pages,
        complete: false,
      };
    }

    const payloadError = graphqlErrors(result.payload);
    if (payloadError) {
      return {
        ok: false,
        status: 200,
        error: payloadError,
        seenIds: [...seenIds],
        pages,
        complete: false,
      };
    }

    const parsed = parseTimelinePayload(result.payload);
    pages += 1;
    const fresh: PostContent[] = [];
    for (const tweet of parsed.tweets) {
      if (seenIds.has(tweet.id)) continue;
      seenIds.add(tweet.id);
      fresh.push(tweet);
    }
    if (fresh.length > 0) await onPage?.(fresh);
    onProgress?.({ page: pages, found: seenIds.size });

    if (parsed.tweets.length === 0 || !parsed.cursor || parsed.cursor === cursor) {
      complete = true;
      break;
    }
    cursor = parsed.cursor;
  }

  return {
    ok: complete,
    status: complete ? 200 : 0,
    error: complete ? null : `Stopped after ${maxPages} pages`,
    seenIds: [...seenIds],
    pages,
    complete,
  };
}

/** Human-readable reason for a failed page fetch. */
export function describeSyncError(status: number, error: string): string {
  if (status === 401 || status === 403) {
    return "X rejected the request. Make sure you are signed in on x.com, then reload.";
  }
  if (status === 404) {
    return "X changed its History endpoint. Reload the page and try again.";
  }
  if (status === 429) {
    return "X rate-limited the sync. Wait a moment and try again.";
  }
  return error || `X returned status ${status}`;
}
