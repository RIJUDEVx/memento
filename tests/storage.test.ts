import { describe, expect, test } from "bun:test";

let stored: Record<string, unknown> = {};
let failGet = false;
let failSet = false;

Object.assign(globalThis, {
  chrome: {
    runtime: { id: "memento-test" },
    storage: {
      onChanged: { addListener() {}, removeListener() {} },
      local: {
        get: async (key: string) => {
          if (failGet) throw new Error("storage read failed");
          return { [key]: stored[key] };
        },
        set: async (value: Record<string, unknown>) => {
          if (failSet) throw new Error("storage write failed");
          stored = { ...stored, ...value };
        },
      },
    },
  },
});

const { loadCategories, saveCategories, loadSyncMeta, saveSyncMeta } =
  await import("@/lib/storage");

const category = {
  id: "cat-a",
  name: "Design",
  color: "violet",
  keywords: ["design"],
  authors: [],
  domains: [],
  createdAt: 1,
};

describe("category storage", () => {
  test("loads coerced categories and lets read failures reject", async () => {
    stored = { "memento:categories": [category] };
    expect(await loadCategories()).toEqual([category]);
    failGet = true;
    await expect(loadCategories()).rejects.toThrow("storage read failed");
    failGet = false;
  });

  test("saves categories and lets write failures reject", async () => {
    stored = {};
    await saveCategories([category]);
    expect(stored["memento:categories"]).toEqual([category]);
    failSet = true;
    await expect(saveCategories([])).rejects.toThrow("storage write failed");
    failSet = false;
    expect(stored["memento:categories"]).toEqual([category]);
  });

  test("sync metadata reads and writes also reject on storage errors", async () => {
    const meta = {
      bookmarks: { lastAttemptAt: 1, lastSuccessAt: 2, complete: true, lastError: null },
      likes: { lastAttemptAt: null, lastSuccessAt: null, complete: false, lastError: null },
    };
    stored = { "memento:sync": meta };
    expect(await loadSyncMeta()).toEqual(meta);
    await saveSyncMeta(meta);
    failGet = true;
    await expect(loadSyncMeta()).rejects.toThrow("storage read failed");
    failGet = false;
    failSet = true;
    await expect(saveSyncMeta(meta)).rejects.toThrow("storage write failed");
    failSet = false;
  });
});
