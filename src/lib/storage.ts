import { browser } from "wxt/browser";

import {
  type Category,
  CATEGORY_COLORS,
  type CategoryColor,
  EMPTY_SYNC_META,
  SOURCE_IDS,
  type SourceId,
  type SyncMeta,
  type SyncSourceMeta,
} from "./types";

export const CATEGORIES_KEY = "memento:categories";
export const SYNC_KEY = "memento:sync";
export const PRUNED_BOOKMARKS_ONLY_KEY = "memento:pruned-likes-v1";
export const SETTINGS_KEY = "memento:settings";

export interface AppSettings {
  enabled: boolean;
  collapsedGroups: string[];
  agentAccess: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  enabled: true,
  collapsedGroups: [],
  agentAccess: false,
};

const stringList = (value: unknown): string[] =>
  Array.isArray(value)
    ? value
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter(Boolean)
    : [];

function isCategoryColor(value: unknown): value is CategoryColor {
  return typeof value === "string" && (CATEGORY_COLORS as readonly string[]).includes(value);
}

export function coerceCategories(value: unknown): Category[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const categories: Category[] = [];
  for (const raw of value) {
    if (typeof raw !== "object" || raw === null) continue;
    const item = raw as Record<string, unknown>;
    const id = typeof item.id === "string" ? item.id.trim() : "";
    const name = typeof item.name === "string" ? item.name.trim() : "";
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    categories.push({
      id,
      name: name.slice(0, 60),
      color: isCategoryColor(item.color) ? item.color : "violet",
      keywords: stringList(item.keywords).map((term) => term.toLowerCase()),
      authors: stringList(item.authors).map((term) => term.toLowerCase().replace(/^@+/, "")),
      domains: stringList(item.domains).map((term) => term.toLowerCase()),
      createdAt: typeof item.createdAt === "number" ? item.createdAt : 0,
      ...(typeof item.pinned === "boolean" ? { pinned: item.pinned } : {}),
    });
  }
  return categories;
}

function coerceSourceMeta(value: unknown): SyncSourceMeta {
  const raw = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  const time = (input: unknown): number | null =>
    typeof input === "number" && Number.isFinite(input) ? input : null;
  return {
    lastAttemptAt: time(raw.lastAttemptAt),
    lastSuccessAt: time(raw.lastSuccessAt),
    complete: raw.complete === true,
    lastError: typeof raw.lastError === "string" && raw.lastError ? raw.lastError : null,
  };
}

export function coerceSyncMeta(value: unknown): SyncMeta {
  const raw = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  const meta = {} as Record<SourceId, SyncSourceMeta>;
  for (const source of SOURCE_IDS) meta[source] = coerceSourceMeta(raw[source]);
  return meta as SyncMeta;
}

export async function loadCategories(): Promise<Category[]> {
  const result = await browser.storage.local.get(CATEGORIES_KEY);
  return coerceCategories(result[CATEGORIES_KEY]);
}

export async function saveCategories(categories: readonly Category[]): Promise<void> {
  await browser.storage.local.set({ [CATEGORIES_KEY]: categories });
}

export async function loadSyncMeta(): Promise<SyncMeta> {
  const result = await browser.storage.local.get(SYNC_KEY);
  return result[SYNC_KEY] === undefined ? EMPTY_SYNC_META : coerceSyncMeta(result[SYNC_KEY]);
}

export async function saveSyncMeta(meta: SyncMeta): Promise<void> {
  await browser.storage.local.set({ [SYNC_KEY]: meta });
}

export async function hasPrunedBookmarksOnly(): Promise<boolean> {
  const result = await browser.storage.local.get(PRUNED_BOOKMARKS_ONLY_KEY);
  return result[PRUNED_BOOKMARKS_ONLY_KEY] === true;
}

export async function markPrunedBookmarksOnly(): Promise<void> {
  await browser.storage.local.set({ [PRUNED_BOOKMARKS_ONLY_KEY]: true });
}

export function coerceSettings(value: unknown): AppSettings {
  if (typeof value !== "object" || value === null) return DEFAULT_SETTINGS;
  const raw = value as Record<string, unknown>;
  const known = ["apps", "pinned", "basics", "topics"];
  const collapsedGroups = Array.isArray(raw.collapsedGroups)
    ? raw.collapsedGroups.filter(
        (item): item is string => typeof item === "string" && known.includes(item),
      )
    : [];
  return {
    enabled: typeof raw.enabled === "boolean" ? raw.enabled : DEFAULT_SETTINGS.enabled,
    collapsedGroups,
    agentAccess: typeof raw.agentAccess === "boolean" ? raw.agentAccess : false,
  };
}

export interface BrowserStorageStats {
  usageBytes: number | null;
  quotaBytes: number | null;
  localStorageBytes: number | null;
}

export interface StorageStatsRequest {
  type: "storage:stats";
}

export function isStorageStatsRequest(value: unknown): value is StorageStatsRequest {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    (value as Record<string, unknown>).type === "storage:stats"
  );
}

/** Query actual extension-origin storage usage/quota (must run in background or extension page). */
export async function readBrowserStorageStats(): Promise<BrowserStorageStats> {
  let usageBytes: number | null = null;
  let quotaBytes: number | null = null;
  let localStorageBytes: number | null = null;
  try {
    const estimate = await navigator.storage?.estimate?.();
    if (estimate) {
      usageBytes = typeof estimate.usage === "number" ? estimate.usage : null;
      quotaBytes = typeof estimate.quota === "number" ? estimate.quota : null;
    }
  } catch {
    // StorageManager estimate unavailable.
  }
  try {
    if (
      typeof chrome !== "undefined" &&
      typeof chrome.storage?.local?.getBytesInUse === "function"
    ) {
      localStorageBytes = await new Promise<number>((resolve, reject) => {
        chrome.storage.local.getBytesInUse(null, (bytes) => {
          const err = chrome.runtime?.lastError;
          if (err) reject(new Error(err.message));
          else resolve(bytes);
        });
      });
    }
  } catch {
    // getBytesInUse unavailable in this runtime.
  }
  return { usageBytes, quotaBytes, localStorageBytes };
}

export async function loadSettings(): Promise<AppSettings> {
  const result = await browser.storage.local.get(SETTINGS_KEY);
  return coerceSettings(result[SETTINGS_KEY]);
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  await browser.storage.local.set({ [SETTINGS_KEY]: coerceSettings(settings) });
}

export function onSettingsChanged(callback: (settings: AppSettings) => void): () => void {
  const listener = (changes: Record<string, { newValue?: unknown }>, areaName: string) => {
    if (areaName !== "local" || !changes[SETTINGS_KEY]) return;
    callback(coerceSettings(changes[SETTINGS_KEY].newValue));
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}

export function onArchiveStorageChanged(
  callback: (change: { categories?: Category[]; sync?: SyncMeta }) => void,
): () => void {
  const listener = (changes: Record<string, { newValue?: unknown }>, areaName: string) => {
    if (areaName !== "local") return;
    const change: { categories?: Category[]; sync?: SyncMeta } = {};
    if (changes[CATEGORIES_KEY])
      change.categories = coerceCategories(changes[CATEGORIES_KEY].newValue);
    if (changes[SYNC_KEY]) change.sync = coerceSyncMeta(changes[SYNC_KEY].newValue);
    if (change.categories !== undefined || change.sync !== undefined) callback(change);
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
