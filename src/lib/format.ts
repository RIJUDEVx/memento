const MAX_DATE_MS = 8_640_000_000_000_000;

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
  return new Date(ms).toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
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
  const date = new Date(ms);
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

export function formatSyncedAt(ms: number | null, now = Date.now()): string {
  if (!ms || !isValidDateMs(ms)) return "Not synced yet";
  const diff = Math.max(0, now - ms);
  if (diff < 45_000) return "Synced just now";
  if (diff < 3_600_000) return `Synced ${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `Synced ${Math.floor(diff / 3_600_000)}h ago`;
  return `Synced ${new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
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
  return new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(
    value,
  );
}

export function xPostUrl(handle: string, id: string): string {
  return `https://x.com/${encodeURIComponent(handle)}/status/${encodeURIComponent(id)}`;
}

export function xProfileUrl(handle: string): string {
  return `https://x.com/${encodeURIComponent(handle)}`;
}
