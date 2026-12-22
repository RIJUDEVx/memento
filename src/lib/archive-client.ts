import { browser } from "wxt/browser";

import type { ArchiveRequest, ArchiveResponse } from "./archive-service";
import type { Category, Post, PostContent, SourceId, SyncMeta, SyncSourceMeta } from "./types";

async function send(request: ArchiveRequest): Promise<ArchiveResponse> {
  let response: ArchiveResponse;
  try {
    response = (await browser.runtime.sendMessage(request)) as ArchiveResponse;
  } catch (error) {
    throw new Error(
      error instanceof Error ? error.message : "Memento's background worker did not answer",
    );
  }
  if (!response) throw new Error("Memento's background worker did not answer");
  return response;
}

function unwrapPosts(response: ArchiveResponse): Post[] {
  if (!response.ok) throw new Error(response.error);
  return response.posts;
}

function unwrapCategories(response: ArchiveResponse): Category[] {
  if (!response.ok) throw new Error(response.error);
  if (!response.categories) throw new Error("Memento's background worker returned no categories");
  return response.categories;
}

export async function archiveAll(): Promise<Post[]> {
  return unwrapPosts(await send({ type: "archive:all" }));
}

export async function archiveMerge(
  source: SourceId,
  tweets: readonly PostContent[],
  now: number,
): Promise<Post[]> {
  return unwrapPosts(await send({ type: "archive:merge", source, tweets: [...tweets], now }));
}

export async function archiveMarkRemoved(
  source: SourceId,
  seenIds: readonly string[],
  now: number,
  syncStartedAt?: number,
): Promise<Post[]> {
  return unwrapPosts(
    await send({
      type: "archive:mark-removed",
      source,
      seenIds: [...seenIds],
      now,
      ...(syncStartedAt !== undefined ? { syncStartedAt } : {}),
    }),
  );
}

export async function archiveToggleCategory(
  postId: string,
  categoryId: string,
  assigned: boolean,
): Promise<Post[]> {
  return unwrapPosts(await send({ type: "archive:toggle-category", postId, categoryId, assigned }));
}

export async function archiveSetSyncSource(
  source: SourceId,
  state: SyncSourceMeta,
): Promise<SyncMeta> {
  const response = await send({ type: "sync:set-source", source, state });
  if (!response.ok) throw new Error(response.error);
  if (!response.syncMeta) throw new Error("Memento's background worker returned no sync metadata");
  return response.syncMeta;
}

export async function archiveUpsertCategory(category: Category): Promise<Category[]> {
  return unwrapCategories(await send({ type: "categories:upsert", category }));
}

export async function archiveDeleteCategory(id: string): Promise<Category[]> {
  return unwrapCategories(await send({ type: "categories:delete", id }));
}
