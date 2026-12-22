import { browser } from "wxt/browser";

import type { ArchiveRequest, ArchiveResponse } from "./archive-service";
import type { Post, PostContent, SourceId } from "./types";

async function send(request: ArchiveRequest): Promise<Post[]> {
  let response: ArchiveResponse;
  try {
    response = (await browser.runtime.sendMessage(request)) as ArchiveResponse;
  } catch (error) {
    throw new Error(
      error instanceof Error ? error.message : "Memento's background worker did not answer",
    );
  }
  if (!response || !response.ok) {
    throw new Error(
      response && !response.ok ? response.error : "Memento's background worker did not answer",
    );
  }
  return response.posts;
}

export function archiveAll(): Promise<Post[]> {
  return send({ type: "archive:all" });
}

export function archiveMerge(
  source: SourceId,
  tweets: readonly PostContent[],
  now: number,
): Promise<Post[]> {
  return send({ type: "archive:merge", source, tweets: [...tweets], now });
}

export function archiveMarkRemoved(
  source: SourceId,
  seenIds: readonly string[],
  now: number,
): Promise<Post[]> {
  return send({ type: "archive:mark-removed", source, seenIds: [...seenIds], now });
}

export function archiveSetCategories(
  postId: string,
  manualCategories: readonly string[],
  hiddenCategories: readonly string[],
): Promise<Post[]> {
  return send({
    type: "archive:set-categories",
    postId,
    manualCategories: [...manualCategories],
    hiddenCategories: [...hiddenCategories],
  });
}
