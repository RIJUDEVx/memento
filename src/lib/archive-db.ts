import { markSourceRemoved, mergePost } from "./archive";
import type { Post, PostContent, SourceId } from "./types";

const DB_NAME = "memento-archive";
const DB_VERSION = 1;
const STORE = "posts";

export interface ArchiveDb {
  all(): Promise<Post[]>;
  merge(source: SourceId, tweets: readonly PostContent[], now: number): Promise<Post[]>;
  markRemoved(source: SourceId, seenIds: readonly string[], now: number): Promise<Post[]>;
  setCategories(
    postId: string,
    manualCategories: readonly string[],
    hiddenCategories: readonly string[],
  ): Promise<Post>;
}

export interface ArchiveDbOptions {
  name?: string;
  factory?: IDBFactory;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed"));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
  });
}

function openDatabase(name: string, factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = factory.open(name, DB_VERSION);
    open.onupgradeneeded = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: "id" });
        store.createIndex("createdAt", "createdAt");
      }
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error ?? new Error("Could not open Memento's archive"));
    open.onblocked = () => reject(new Error("Memento's archive is open in another tab"));
  });
}

/** IndexedDB lives on the extension origin, not x.com's; only the background worker touches it. */
export function createArchiveDb(options: ArchiveDbOptions = {}): ArchiveDb {
  const name = options.name ?? DB_NAME;
  const factory = options.factory ?? globalThis.indexedDB;
  let opening: Promise<IDBDatabase> | null = null;
  const open = (): Promise<IDBDatabase> => {
    if (!opening) opening = openDatabase(name, factory);
    return opening;
  };

  const all = async (): Promise<Post[]> => {
    const db = await open();
    const tx = db.transaction(STORE, "readonly");
    const posts = await requestToPromise(tx.objectStore(STORE).getAll() as IDBRequest<Post[]>);
    await transactionDone(tx);
    return posts;
  };

  return {
    all,
    async merge(source, tweets, now) {
      if (tweets.length === 0) return [];
      const db = await open();
      const existing = await all();
      const byId = new Map(existing.map((post) => [post.id, post]));
      const merged = tweets.map((tweet) => mergePost(byId.get(tweet.id), tweet, source, now));
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      for (const post of merged) store.put(post);
      await transactionDone(tx);
      return merged;
    },
    async markRemoved(source, seenIds, now) {
      const db = await open();
      const existing = await all();
      const changed = markSourceRemoved(existing, source, new Set(seenIds), now);
      if (changed.length === 0) return [];
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      for (const post of changed) store.put(post);
      await transactionDone(tx);
      return changed;
    },
    async setCategories(postId, manualCategories, hiddenCategories) {
      const db = await open();
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const existing = await requestToPromise(store.get(postId) as IDBRequest<Post | undefined>);
      if (!existing) {
        tx.abort();
        throw new Error("That post is no longer in the archive");
      }
      const updated: Post = {
        ...existing,
        manualCategories: [...new Set(manualCategories)],
        hiddenCategories: [...new Set(hiddenCategories)],
        updatedAt: Date.now(),
      };
      store.put(updated);
      await transactionDone(tx);
      return updated;
    },
  };
}
