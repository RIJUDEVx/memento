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

const {
  loadCategories,
  saveCategories,
  loadSettings,
  loadSyncMeta,
  saveSettings,
  saveSyncMeta,
  coerceSettings,
} = await import("@/lib/storage");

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

  test("preserves explicit pinned flags and omits them when absent", async () => {
    stored = {
      "memento:categories": [
        { ...category, id: "cat-pinned", pinned: true },
        { ...category, id: "cat-unpinned", pinned: false },
        { ...category, id: "cat-plain" },
      ],
    };
    const loaded = await loadCategories();
    expect(loaded[0].pinned).toBe(true);
    expect(loaded[1].pinned).toBe(false);
    expect("pinned" in loaded[2]).toBe(false);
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

  describe("app settings", () => {
    test("defaults to enabled and coerces stored values", async () => {
      expect(coerceSettings(undefined)).toEqual({
        enabled: true,
        collapsedGroups: [],
        agentAccess: false,
      });
      expect(coerceSettings({ enabled: false, agentAccess: true })).toEqual({
        enabled: false,
        collapsedGroups: [],
        agentAccess: true,
      });
      expect(coerceSettings({ enabled: "yes", agentAccess: "yes" })).toEqual({
        enabled: true,
        collapsedGroups: [],
        agentAccess: false,
      });
      expect(coerceSettings(null)).toEqual({
        enabled: true,
        collapsedGroups: [],
        agentAccess: false,
      });

      stored = {};
      expect(await loadSettings()).toEqual({
        enabled: true,
        collapsedGroups: [],
        agentAccess: false,
      });
      await saveSettings({ enabled: false, collapsedGroups: [], agentAccess: true });
      expect(stored["memento:settings"]).toEqual({
        enabled: false,
        collapsedGroups: [],
        agentAccess: true,
      });
      expect(await loadSettings()).toEqual({
        enabled: false,
        collapsedGroups: [],
        agentAccess: true,
      });
    });

    test("settings writes reject on storage errors", async () => {
      failSet = true;
      await expect(
        saveSettings({ enabled: false, collapsedGroups: [], agentAccess: false }),
      ).rejects.toThrow("storage write failed");
      failSet = false;
      failGet = true;
      await expect(loadSettings()).rejects.toThrow("storage read failed");
      failGet = false;
    });
  });
});
