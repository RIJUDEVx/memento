import type { Post, PostContent, SourceId, SourceState } from "./types";

const CONTENT_KEYS = [
  "id",
  "author",
  "text",
  "createdAt",
  "lang",
  "media",
  "links",
  "quoted",
  "metrics",
] as const satisfies readonly (keyof PostContent)[];

export function sameContent(a: PostContent, b: PostContent): boolean {
  return CONTENT_KEYS.every((key) => JSON.stringify(a[key]) === JSON.stringify(b[key]));
}

function contentOf(post: Post): PostContent {
  return {
    id: post.id,
    author: post.author,
    text: post.text,
    createdAt: post.createdAt,
    lang: post.lang,
    media: post.media,
    links: post.links,
    quoted: post.quoted,
    metrics: post.metrics,
  };
}

/** Fold one parsed tweet into the archive, preserving manual state and nested sources. */
export function mergePost(
  previous: Post | undefined,
  incoming: PostContent,
  source: SourceId,
  now: number,
): Post {
  if (!previous) {
    const state: SourceState = { firstSeenAt: now, lastSeenAt: now, removedAt: null };
    return {
      ...incoming,
      sources: { [source]: state },
      manualCategories: [],
      hiddenCategories: [],
      firstSeenAt: now,
      lastSeenAt: now,
      updatedAt: now,
    };
  }

  const existingSource = previous.sources[source];
  const nextSource: SourceState = existingSource
    ? { ...existingSource, lastSeenAt: now, removedAt: null }
    : { firstSeenAt: now, lastSeenAt: now, removedAt: null };
  // A deleted quoted post comes back as a tombstone (null). Keep the copy we
  // already archived instead of erasing the quote on the next sync.
  const nextContent: PostContent = {
    ...incoming,
    quoted: incoming.quoted ?? previous.quoted,
  };
  const unchanged = sameContent(contentOf(previous), nextContent);

  if (unchanged && existingSource && existingSource.removedAt === null) {
    return {
      ...previous,
      sources: { ...previous.sources, [source]: nextSource },
      lastSeenAt: now,
      updatedAt: now,
    };
  }

  return {
    ...previous,
    ...nextContent,
    sources: { ...previous.sources, [source]: nextSource },
    lastSeenAt: now,
    updatedAt: now,
  };
}

export function mergePosts(
  existing: ReadonlyMap<string, Post>,
  incoming: readonly PostContent[],
  source: SourceId,
  now: number,
): Post[] {
  const byId = new Map(existing);
  const changed: Post[] = [];
  for (const tweet of incoming) {
    const merged = mergePost(byId.get(tweet.id), tweet, source, now);
    byId.set(tweet.id, merged);
    changed.push(merged);
  }
  return changed;
}

/**
 * After a complete sync of `source`, every archived post from that source that
 * did not appear is marked removed. Returns only the posts that changed.
 */
export function markSourceRemoved(
  posts: readonly Post[],
  source: SourceId,
  seenIds: ReadonlySet<string>,
  now: number,
  syncStartedAt?: number,
): Post[] {
  const changed: Post[] = [];
  for (const post of posts) {
    const state = post.sources[source];
    if (!state || state.removedAt !== null || seenIds.has(post.id)) continue;
    // Another tab's sync (or an embedded page merge) may have seen this post
    // after the current run started; that fresher sighting wins.
    if (syncStartedAt !== undefined && state.lastSeenAt >= syncStartedAt) continue;
    changed.push({
      ...post,
      sources: {
        ...post.sources,
        [source]: { ...state, removedAt: now },
      },
      updatedAt: now,
    });
  }
  return changed;
}
