import { markSourceRemoved, mergePost } from "./archive";
import { setCategory } from "./categorize";
import type { Post, PostContent, SourceId } from "./types";

const DB_NAME = "memento-archive";
const DB_VERSION = 1;
const STORE = "posts";

export interface ArchiveDb {
  all(): Promise<Post[]>;
  merge(source: SourceId, tweets: readonly PostContent[], now: number): Promise<Post[]>;
  markRemoved(
    source: SourceId,
    seenIds: readonly string[],
    now: number,
    syncStartedAt?: number,
  ): Promise<Post[]>;
  toggleCategory(postId: string, categoryId: string, assigned: boolean, now: number): Promise<Post>;
  /** One-time cleanup: drop posts that were only liked and strip legacy likes source state. */
  pruneLegacy(): Promise<{ removed: number; updated: number }>;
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

/**
 * IndexedDB lives on the extension origin, not x.com's; only the background
 * worker touches it. Every mutation reads and writes inside one readwrite
 * transaction so concurrent page merges, syncs and category toggles cannot
 * overwrite each other with stale copies.
 */
export function createArchiveDb(options: ArchiveDbOptions = {}): ArchiveDb {
  const name = options.name ?? DB_NAME;
  const factory = options.factory ?? globalThis.indexedDB;
  let opening: Promise<IDBDatabase> | null = null;

  const open = (): Promise<IDBDatabase> => {
    if (!opening) {
      opening = openDatabase(name, factory)
        .then((db) => {
          db.onversionchange = () => {
            db.close();
            opening = null;
          };
          return db;
        })
        .catch((error) => {
          opening = null;
          throw error;
        });
    }
    return opening;
  };

  const all = async (): Promise<Post[]> => {
    const db = await open();
    const tx = db.transaction(STORE, "readonly");
    const done = transactionDone(tx);
    const posts = await requestToPromise(tx.objectStore(STORE).getAll() as IDBRequest<Post[]>);
    await done;
    return posts;
  };

  return {
    all,

    async merge(source, tweets, now) {
      if (tweets.length === 0) return [];
      const db = await open();
      const tx = db.transaction(STORE, "readwrite");
      const done = transactionDone(tx);
      const store = tx.objectStore(STORE);
      const merged = await new Promise<Post[]>((resolve, reject) => {
        const out: Post[] = [];
        let index = 0;
        const next = () => {
          if (index >= tweets.length) {
            resolve(out);
            return;
          }
          const tweet = tweets[index];
          index += 1;
          const request = store.get(tweet.id) as IDBRequest<Post | undefined>;
          request.onsuccess = () => {
            try {
              const post = mergePost(request.result, tweet, source, now);
              store.put(post);
              out.push(post);
              next();
            } catch (error) {
              reject(error instanceof Error ? error : new Error("Could not merge post"));
            }
          };
          request.onerror = () =>
            reject(request.error ?? new Error("Could not read archived post"));
        };
        next();
      }).catch(async (error) => {
        await done.catch(() => {});
        throw error;
      });
      await done;
      return merged;
    },

    async markRemoved(source, seenIds, now, syncStartedAt) {
      const db = await open();
      const tx = db.transaction(STORE, "readwrite");
      const done = transactionDone(tx);
      const store = tx.objectStore(STORE);
      const changed = await new Promise<Post[]>((resolve, reject) => {
        const request = store.getAll() as IDBRequest<Post[]>;
        request.onsuccess = () => {
          try {
            const posts = markSourceRemoved(
              request.result,
              source,
              new Set(seenIds),
              now,
              syncStartedAt,
            );
            for (const post of posts) store.put(post);
            resolve(posts);
          } catch (error) {
            reject(error instanceof Error ? error : new Error("Could not mark posts removed"));
          }
        };
        request.onerror = () => reject(request.error ?? new Error("Could not read archived posts"));
      }).catch(async (error) => {
        await done.catch(() => {});
        throw error;
      });
      await done;
      return changed;
    },

    async toggleCategory(postId, categoryId, assigned, now) {
      const db = await open();
      const tx = db.transaction(STORE, "readwrite");
      const done = transactionDone(tx);
      const store = tx.objectStore(STORE);
      const updated = await new Promise<Post>((resolve, reject) => {
        const request = store.get(postId) as IDBRequest<Post | undefined>;
        request.onsuccess = () => {
          const existing = request.result;
          if (!existing) {
            reject(new Error("That post is no longer in the archive"));
            try {
              tx.abort();
            } catch {
              // Transaction already finished.
            }
            return;
          }
          try {
            const next: Post = {
              ...setCategory(existing, categoryId, assigned),
              updatedAt: now,
            };
            store.put(next);
            resolve(next);
          } catch (error) {
            reject(error instanceof Error ? error : new Error("Could not update category"));
          }
        };
        request.onerror = () => reject(request.error ?? new Error("Could not read archived post"));
      }).catch(async (error) => {
        await done.catch(() => {});
        throw error;
      });
      await done;
      return updated;
    },

    async pruneLegacy() {
      const db = await open();
      const tx = db.transaction(STORE, "readwrite");
      const done = transactionDone(tx);
      const store = tx.objectStore(STORE);
      const result = await new Promise<{ removed: number; updated: number }>((resolve, reject) => {
        const request = store.getAll() as IDBRequest<
          Array<Post & { sources: Record<string, unknown> }>
        >;
        request.onsuccess = () => {
          try {
            let removed = 0;
            let updated = 0;
            for (const post of request.result) {
              const sources = post.sources ?? {};
              if (!sources.bookmarks) {
                store.delete(post.id);
                removed += 1;
                continue;
              }
              const extra = Object.keys(sources).filter((key) => key !== "bookmarks");
              if (extra.length > 0) {
                const next = {
                  ...post,
                  sources: { bookmarks: sources.bookmarks },
                } as Post;
                store.put(next);
                updated += 1;
              }
            }
            resolve({ removed, updated });
          } catch (error) {
            reject(error instanceof Error ? error : new Error("Could not prune legacy posts"));
          }
        };
        request.onerror = () => reject(request.error ?? new Error("Could not read archived posts"));
      }).catch(async (error) => {
        await done.catch(() => {});
        throw error;
      });
      await done;
      return result;
    },
  };
}
