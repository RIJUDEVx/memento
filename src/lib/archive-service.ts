import type { ArchiveDb } from "./archive-db";
import { type Post, type PostContent, SOURCE_IDS, type SourceId } from "./types";

export type ArchiveRequest =
  | { type: "archive:all" }
  | { type: "archive:merge"; source: SourceId; tweets: PostContent[]; now: number }
  | { type: "archive:mark-removed"; source: SourceId; seenIds: string[]; now: number }
  | {
      type: "archive:set-categories";
      postId: string;
      manualCategories: string[];
      hiddenCategories: string[];
    };

export type ArchiveResponse = { ok: true; posts: Post[] } | { ok: false; error: string };

function isSourceId(value: unknown): value is SourceId {
  return typeof value === "string" && (SOURCE_IDS as readonly string[]).includes(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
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
        typeof value.now === "number" &&
        value.tweets.every((tweet) => isRecord(tweet) && typeof tweet.id === "string")
      );
    case "archive:mark-removed":
      return (
        isSourceId(value.source) &&
        Array.isArray(value.seenIds) &&
        value.seenIds.every((id) => typeof id === "string") &&
        typeof value.now === "number"
      );
    case "archive:set-categories":
      return (
        typeof value.postId === "string" &&
        Array.isArray(value.manualCategories) &&
        value.manualCategories.every((id) => typeof id === "string") &&
        Array.isArray(value.hiddenCategories) &&
        value.hiddenCategories.every((id) => typeof id === "string")
      );
    default:
      return false;
  }
}

export async function handleArchiveRequest(
  db: ArchiveDb,
  request: ArchiveRequest,
): Promise<ArchiveResponse> {
  try {
    switch (request.type) {
      case "archive:all":
        return { ok: true, posts: await db.all() };
      case "archive:merge":
        return { ok: true, posts: await db.merge(request.source, request.tweets, request.now) };
      case "archive:mark-removed":
        return {
          ok: true,
          posts: await db.markRemoved(request.source, request.seenIds, request.now),
        };
      case "archive:set-categories":
        return {
          ok: true,
          posts: [
            await db.setCategories(
              request.postId,
              request.manualCategories,
              request.hiddenCategories,
            ),
          ],
        };
    }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Archive request failed" };
  }
}
