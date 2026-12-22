import { createRoot } from "react-dom/client";

import App from "@/components/App";
import { createAppStore, initialState } from "@/lib/app-store";
import { setCategory } from "@/lib/categorize";
import { type ArchiveBackend, createController } from "@/lib/controller";
import { installShortcuts } from "@/lib/shortcuts";
import type { Category, Post, SyncMeta } from "@/lib/types";

import { demoCategories, demoMeta, demoPosts } from "./demo-data";

import "@/styles/fonts.css";
import "@/styles/app.css";

const empty = new URLSearchParams(location.search).has("empty");

let posts: Post[] = empty ? [] : structuredClone(demoPosts);
let categories: Category[] = empty ? [] : structuredClone(demoCategories);
let meta: SyncMeta = structuredClone(demoMeta);

const backend: ArchiveBackend = {
  allPosts: async () => posts,
  merge: async () => [],
  markRemoved: async (_source, _seenIds, _now, _syncStartedAt) => [],
  toggleCategory: async (postId, categoryId, assigned) => {
    const index = posts.findIndex((post) => post.id === postId);
    if (index < 0) throw new Error("That post is no longer in the archive");
    const updated: Post = {
      ...setCategory(posts[index], categoryId, assigned),
      updatedAt: Date.now(),
    };
    posts = posts.map((post, i) => (i === index ? updated : post));
    return [updated];
  },
  upsertCategory: async (category) => {
    categories = categories.some((item) => item.id === category.id)
      ? categories.map((item) => (item.id === category.id ? category : item))
      : [...categories, category];
    return [...categories];
  },
  deleteCategory: async (id) => {
    categories = categories.filter((item) => item.id !== id);
    return [...categories];
  },
  loadCategories: async () => categories,
  loadSyncMeta: async () => meta,
  updateSyncMeta: async (source, state) => {
    meta = { ...meta, [source]: state };
    return { ...meta };
  },
};

const store = createAppStore({
  ...initialState(location.pathname),
  posts,
  categories,
  syncMeta: empty ? null : meta,
  ready: true,
});

const controller = createController({ store, backend, autoSync: false });
installShortcuts(window, controller);

const container = document.getElementById("root");
if (container) {
  createRoot(container).render(<App controller={controller} />);
  requestAnimationFrame(() => {
    document.querySelector<HTMLElement>(".memento-root")?.focus();
  });
}
