const MAX_DATE_MS = 8_640_000_000_000_000;

// Reuse Intl formatters across renders; constructing them per card mount is
// ~50x slower in V8 and compounds noticeably while scrolling on slower CPUs.
const fullDateFormatter = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const shortDateFormatter = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
});
const shortDateYearFormatter = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  year: "numeric",
});
const compactNumberFormatter = new Intl.NumberFormat(undefined, {
  notation: "compact",
  maximumFractionDigits: 1,
});

function isValidDateMs(ms: number): boolean {
  return ms > 0 && Number.isFinite(ms) && Math.abs(ms) <= MAX_DATE_MS;
}

export function toIsoDate(ms: number): string | undefined {
  if (!Number.isFinite(ms) || Math.abs(ms) > MAX_DATE_MS) return undefined;
  try {
    return new Date(ms).toISOString();
  } catch {
    return undefined;
  }
}

export function formatFullDate(ms: number): string {
  if (!isValidDateMs(ms)) return "Unknown date";
  return fullDateFormatter.format(ms);
}

/** Compact timestamp like X: 3h, 2d, Dec 21, or Dec 21, 2024. */
export function formatPostTime(ms: number, now = Date.now()): string {
  if (!isValidDateMs(ms)) return "Unknown";
  const diff = Math.max(0, now - ms);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (diff < minute) return `${Math.max(1, Math.floor(diff / 1000))}s`;
  if (diff < hour) return `${Math.floor(diff / minute)}m`;
  if (diff < day) return `${Math.floor(diff / hour)}h`;
  if (diff < 7 * day) return `${Math.floor(diff / day)}d`;
  const sameYear = new Date(ms).getFullYear() === new Date(now).getFullYear();
  return sameYear ? shortDateFormatter.format(ms) : shortDateYearFormatter.format(ms);
}

export function formatSyncedAt(ms: number | null, now = Date.now()): string {
  if (!ms || !isValidDateMs(ms)) return "Not synced yet";
  const diff = Math.max(0, now - ms);
  if (diff < 45_000) return "Synced just now";
  if (diff < 3_600_000) return `Synced ${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `Synced ${Math.floor(diff / 3_600_000)}h ago`;
  return `Synced ${shortDateFormatter.format(ms)}`;
}

export function formatDuration(ms: number | null): string {
  if (!ms || ms <= 0) return "";
  const total = Math.round(ms / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function formatCompact(value: number | null | undefined): string {
  if (!value) return "0";
  return compactNumberFormatter.format(value);
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb < 10 ? mb.toFixed(2) : mb.toFixed(1)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

/**
 * Request a feed-sized variant from X's media CDN while keeping the archived
 * original URL untouched for the lightbox. Non-X URLs pass through unchanged.
 */
export function feedImageUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.hostname !== "pbs.twimg.com" || !parsed.pathname.startsWith("/media/")) return url;
    const size = parsed.searchParams.get("name");
    if (size === "small" || size === "medium" || size === "thumb") return url;
    parsed.searchParams.set("name", "medium");
    return parsed.toString();
  } catch {
    return url;
  }
}

export function xPostUrl(handle: string, id: string): string {
  return `https://x.com/${encodeURIComponent(handle)}/status/${encodeURIComponent(id)}`;
}

export function xProfileUrl(handle: string): string {
  return `https://x.com/${encodeURIComponent(handle)}`;
}
