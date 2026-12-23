import { parseTimelinePayload, timelineSource } from "./timeline";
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

export interface SyncSeed {
  ids: readonly string[];
  cursor: string | null;
  /** True when the embedded first page already contained an active archived post. */
  hadKnown?: boolean;
}

export interface SyncSourceOptions {
  source: SourceId;
  query: QueryDescriptor;
  /** First page already embedded in the History HTML, so it need not be fetched again. */
  seed?: SyncSeed;
  /**
   * Active post IDs already archived for this source. When provided, pagination
   * stops after the first page containing any of these IDs (quick sync) and
   * returns `stoppedEarly: true, complete: false` so removals are never marked.
   */
  stopOnKnownIds?: ReadonlySet<string>;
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
  stoppedEarly: boolean;
}

const DEFAULT_MAX_PAGES = 400;
const DEFAULT_DELAY_MS = 350;
const CANCELLED = "Sync cancelled";

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryable(status: number): boolean {
  return status === 429 || (status >= 500 && status < 600);
}

export function graphqlErrors(payload: unknown): string | null {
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

/**
 * Paginate one History source from the top until X runs out of pages. A run is
 * complete only after reaching a terminal page without any protocol anomaly;
 * anything less must not trigger removal marking.
 */
export async function syncSource(options: SyncSourceOptions): Promise<SyncSourceResult> {
  const {
    source,
    query,
    seed,
    stopOnKnownIds,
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
  if (seed) for (const id of seed.ids) seenIds.add(id);
  let cursor: string | null = seed ? seed.cursor : null;
  let pages = 0;
  let complete = Boolean(seed && cursor === null);
  let stoppedEarly = false;
  let softError: string | null = null;
  let unreadableEntries = 0;

  if (!complete && stopOnKnownIds && seed?.hadKnown) {
    stoppedEarly = true;
  }

  const cancelled = (): SyncSourceResult => ({
    ok: false,
    status: 0,
    error: CANCELLED,
    seenIds: [...seenIds],
    pages,
    complete: false,
    stoppedEarly: false,
  });
  const failed = (status: number, error: string): SyncSourceResult => ({
    ok: false,
    status,
    error,
    seenIds: [...seenIds],
    pages,
    complete: false,
    stoppedEarly: false,
  });

  for (let page = 1; !complete && !stoppedEarly && page <= maxPages; page += 1) {
    if (signal?.aborted) return cancelled();
    const cursorKey = cursor ?? "first";
    if (seenCursors.has(cursorKey)) {
      return failed(0, "X returned a repeated History cursor");
    }
    seenCursors.add(cursorKey);

    if (page > 1 && delayMs > 0) {
      await sleep(delayMs);
      if (signal?.aborted) return cancelled();
    }

    const variables = { ...query.variables, cursor };
    let result = await fetchPage({ source, query, variables, cursor });
    if (!result.ok && isRetryable(result.status)) {
      if (signal?.aborted) return cancelled();
      await sleep(1500);
      if (signal?.aborted) return cancelled();
      result = await fetchPage({ source, query, variables, cursor });
    }
    if (signal?.aborted) return cancelled();
    if (!result.ok) {
      return failed(result.status, result.error);
    }

    const payloadError = graphqlErrors(result.payload);
    const parsed = parseTimelinePayload(result.payload);
    if (!parsed.recognized) {
      return failed(200, payloadError ?? "X returned an unrecognized History response");
    }
    if (timelineSource(result.payload) !== source) {
      return failed(200, payloadError ?? `X returned a different History list than ${source}`);
    }
    // X can return a usable timeline alongside field-level GraphQL errors.
    // Keep archiving the page, but never let this run mark posts removed.
    if (payloadError && !softError) softError = payloadError;

    pages += 1;
    let hitKnown = false;
    for (const id of parsed.unparsedTweetIds) {
      seenIds.add(id);
      if (stopOnKnownIds?.has(id)) hitKnown = true;
    }
    unreadableEntries += parsed.unparsedEntries;
    const fresh: PostContent[] = [];
    for (const tweet of parsed.tweets) {
      if (stopOnKnownIds?.has(tweet.id)) hitKnown = true;
      if (seenIds.has(tweet.id)) continue;
      seenIds.add(tweet.id);
      fresh.push(tweet);
    }
    if (fresh.length > 0) await onPage?.(fresh);
    onProgress?.({ page: pages, found: seenIds.size });

    if (!parsed.cursor) {
      complete = true;
      break;
    }
    if (seenCursors.has(parsed.cursor)) {
      // X's terminal page sometimes repeats the cursor with no entries at all.
      if (!parsed.hasEntries) {
        complete = true;
        break;
      }
      return failed(0, "X returned a repeated History cursor");
    }
    if (stopOnKnownIds && hitKnown) {
      stoppedEarly = true;
      break;
    }
    cursor = parsed.cursor;
  }

  if ((complete || stoppedEarly) && unreadableEntries > 0) {
    return failed(
      200,
      `X returned ${unreadableEntries} History ${unreadableEntries === 1 ? "entry" : "entries"} Memento could not read`,
    );
  }
  if ((complete || stoppedEarly) && softError) return failed(200, softError);
  if (complete) {
    return {
      ok: true,
      status: 200,
      error: null,
      seenIds: [...seenIds],
      pages,
      complete: true,
      stoppedEarly: false,
    };
  }
  if (stoppedEarly) {
    return {
      ok: true,
      status: 200,
      error: null,
      seenIds: [...seenIds],
      pages,
      complete: false,
      stoppedEarly: true,
    };
  }
  return {
    ok: false,
    status: 0,
    error: `Stopped after ${maxPages} pages`,
    seenIds: [...seenIds],
    pages,
    complete: false,
    stoppedEarly: false,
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
