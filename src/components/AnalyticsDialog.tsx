import { useCallback, useMemo, useState } from "react";
import { browser } from "wxt/browser";

import Icon from "@/components/Icon";
import { computeArchiveAnalytics } from "@/lib/analytics";
import { formatBytes, formatFullDate } from "@/lib/format";
import { type BrowserStorageStats, readBrowserStorageStats } from "@/lib/storage";
import type { Category, Post, SyncMeta } from "@/lib/types";
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogTitle,
} from "@/ui/Dialog";

interface AnalyticsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  posts: readonly Post[];
  categories: readonly Category[];
  syncMeta: SyncMeta | null;
}

function isExtensionContext(): boolean {
  try {
    return typeof chrome !== "undefined" && Boolean(chrome.runtime?.id);
  } catch {
    return false;
  }
}

export default function AnalyticsDialog({
  open,
  onOpenChange,
  posts,
  categories,
  syncMeta,
}: AnalyticsDialogProps) {
  const [browserStats, setBrowserStats] = useState<BrowserStorageStats | null>(null);
  const analytics = useMemo(
    () => computeArchiveAnalytics(posts, categories, syncMeta),
    [posts, categories, syncMeta],
  );

  const loadBrowserStatsRef = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    let alive = true;
    const apply = (next: BrowserStorageStats) => {
      if (alive) setBrowserStats(next);
    };
    if (isExtensionContext()) {
      void browser.runtime
        .sendMessage({ type: "storage:stats" })
        .then((res: unknown) => {
          if (typeof res !== "object" || res === null) return;
          const data = res as Record<string, unknown>;
          if (data.ok === true) {
            apply({
              usageBytes: typeof data.usageBytes === "number" ? data.usageBytes : null,
              quotaBytes: typeof data.quotaBytes === "number" ? data.quotaBytes : null,
              localStorageBytes:
                typeof data.localStorageBytes === "number" ? data.localStorageBytes : null,
            });
          }
        })
        .catch(() => {
          // Fall back cleanly if the background worker is waking or unavailable.
        });
    } else {
      void readBrowserStorageStats().then(apply);
    }
    return () => {
      alive = false;
    };
  }, []);

  const { storage, counts, monthly, topCategories, topAuthors, topDomains, dateRange } = analytics;
  const totalBytes = Math.max(1, storage.totalEstimatedBytes);
  const segments = [
    { key: "text", label: "Post text & metadata", bytes: storage.breakdown.textAndMetaBytes },
    { key: "quoted", label: "Quoted posts", bytes: storage.breakdown.quotedBytes },
    { key: "media", label: "Media metadata", bytes: storage.breakdown.mediaMetaBytes },
    { key: "links", label: "Links", bytes: storage.breakdown.linksBytes },
    {
      key: "meta",
      label: "Categories & sync",
      bytes: storage.categoriesBytes + storage.syncMetaBytes,
    },
  ];

  const maxMonth = Math.max(1, ...monthly.map((item) => item.count));
  const maxCat = Math.max(1, ...topCategories.map((item) => item.count));
  const maxAuthor = Math.max(1, ...topAuthors.map((item) => item.count));
  const maxDomain = Math.max(1, ...topDomains.map((item) => item.count));
  const quotaPct =
    browserStats?.usageBytes !== null &&
    browserStats?.usageBytes !== undefined &&
    browserStats?.quotaBytes &&
    browserStats.quotaBytes > 0
      ? Math.min(100, (browserStats.usageBytes / browserStats.quotaBytes) * 100)
      : null;

  return (
    <GlassDialog open={open} onOpenChange={onOpenChange}>
      <GlassDialogContent size="lg" placement="center" className="analytics-dialog-shell">
        <div ref={loadBrowserStatsRef} className="agent-dialog">
          <div className="dialog-head">
            <div>
              <GlassDialogTitle>Storage &amp; analytics</GlassDialogTitle>
              <GlassDialogDescription>
                Local archive footprint on this device. Images and videos stream from X&apos;s CDN —
                only metadata and URLs are stored in IndexedDB.
              </GlassDialogDescription>
            </div>
            <GlassDialogClose label="Close storage analytics">
              <Icon name="cancel" size={16} />
            </GlassDialogClose>
          </div>

          <div className="dialog-body analytics-body">
            <div className="analytics-kpis">
              <div className="analytics-kpi">
                <span className="analytics-kpi-label">Archive data</span>
                <strong className="analytics-kpi-value">
                  {formatBytes(storage.totalEstimatedBytes)}
                </strong>
                <span className="analytics-kpi-sub">
                  avg {formatBytes(storage.avgPostBytes)} / post
                </span>
              </div>
              <div className="analytics-kpi">
                <span className="analytics-kpi-label">Extension quota</span>
                <strong className="analytics-kpi-value">
                  {browserStats?.usageBytes !== null && browserStats?.usageBytes !== undefined
                    ? formatBytes(browserStats.usageBytes)
                    : "—"}
                </strong>
                <span className="analytics-kpi-sub">
                  {browserStats?.quotaBytes
                    ? `of ${formatBytes(browserStats.quotaBytes)} (${quotaPct !== null && quotaPct < 0.1 ? "<0.1" : quotaPct?.toFixed(1)}%)`
                    : "Available in installed extension"}
                </span>
              </div>
              <div className="analytics-kpi">
                <span className="analytics-kpi-label">Bookmarks</span>
                <strong className="analytics-kpi-value">{counts.total}</strong>
                <span className="analytics-kpi-sub">
                  {counts.removed} removed ({counts.removedPct}%) · {counts.uncategorized}{" "}
                  uncategorized
                </span>
              </div>
              <div className="analytics-kpi">
                <span className="analytics-kpi-label">Media &amp; links</span>
                <strong className="analytics-kpi-value">
                  {counts.mediaItems} media · {counts.linkItems} links
                </strong>
                <span className="analytics-kpi-sub">
                  {counts.withVideo} video/GIF · {counts.withImage} photo · {counts.quotedCount}{" "}
                  quotes
                </span>
              </div>
            </div>

            {quotaPct !== null ? (
              <div className="analytics-quota-track" aria-label="Browser storage quota used">
                <span
                  className="analytics-quota-fill"
                  style={{ width: `${Math.max(1, quotaPct)}%` }}
                />
              </div>
            ) : null}

            <section className="analytics-section">
              <div className="analytics-section-head">
                <h3>Storage breakdown</h3>
                {browserStats?.localStorageBytes !== null &&
                browserStats?.localStorageBytes !== undefined ? (
                  <span className="analytics-note">
                    chrome.storage.local: {formatBytes(browserStats.localStorageBytes)}
                  </span>
                ) : null}
              </div>
              <div className="analytics-stack" aria-hidden="true">
                {segments.map((seg) =>
                  seg.bytes > 0 ? (
                    <span
                      key={seg.key}
                      className={`analytics-seg is-${seg.key}`}
                      style={{ flexGrow: seg.bytes }}
                      title={`${seg.label}: ${formatBytes(seg.bytes)}`}
                    />
                  ) : null,
                )}
              </div>
              <div className="analytics-legend">
                {segments.map((seg) => {
                  const pct = Math.round((seg.bytes / totalBytes) * 100);
                  return (
                    <div key={seg.key} className="analytics-legend-row">
                      <span className={`analytics-swatch is-${seg.key}`} aria-hidden="true" />
                      <span className="analytics-legend-label">{seg.label}</span>
                      <span className="analytics-legend-val">
                        {formatBytes(seg.bytes)} <small>({pct}%)</small>
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>

            {monthly.length > 0 ? (
              <section className="analytics-section">
                <div className="analytics-section-head">
                  <h3>Posts by month</h3>
                  {dateRange ? (
                    <span className="analytics-note">
                      {formatFullDate(dateRange.oldestCreatedAt).split(",")[0]} –{" "}
                      {formatFullDate(dateRange.newestCreatedAt).split(",")[0]}
                    </span>
                  ) : null}
                </div>
                <div className="analytics-bars" role="list" aria-label="Bookmarks by month">
                  {monthly.map((bucket) => (
                    <div
                      key={bucket.month}
                      role="listitem"
                      className="analytics-bar-col"
                      title={`${bucket.month}: ${bucket.count} ${bucket.count === 1 ? "post" : "posts"}`}
                    >
                      <span className="analytics-bar-count">{bucket.count}</span>
                      <div className="analytics-bar-track">
                        <span
                          className="analytics-bar-fill"
                          style={{ height: `${Math.max(4, (bucket.count / maxMonth) * 100)}%` }}
                        />
                      </div>
                      <span className="analytics-bar-label">{bucket.label}</span>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            <div className="analytics-grid">
              {topCategories.length > 0 ? (
                <section className="analytics-section">
                  <h3>Top categories</h3>
                  <div className="analytics-hbars">
                    {topCategories.map((cat) => (
                      <div key={cat.id} className="analytics-hbar-row">
                        <span className="analytics-hbar-name">
                          <span className="cat-dot" data-color={cat.color} />
                          <span>{cat.name}</span>
                        </span>
                        <span className="analytics-hbar-track">
                          <span
                            className="analytics-hbar-fill"
                            data-color={cat.color}
                            style={{ width: `${(cat.count / maxCat) * 100}%` }}
                          />
                        </span>
                        <span className="analytics-hbar-count">{cat.count}</span>
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}

              {topAuthors.length > 0 ? (
                <section className="analytics-section">
                  <h3>Top authors</h3>
                  <div className="analytics-hbars">
                    {topAuthors.map((author) => (
                      <div key={author.handle} className="analytics-hbar-row">
                        <span className="analytics-hbar-name">@{author.handle}</span>
                        <span className="analytics-hbar-track">
                          <span
                            className="analytics-hbar-fill is-neutral"
                            style={{ width: `${(author.count / maxAuthor) * 100}%` }}
                          />
                        </span>
                        <span className="analytics-hbar-count">{author.count}</span>
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}

              {topDomains.length > 0 ? (
                <section className="analytics-section">
                  <h3>Top domains</h3>
                  <div className="analytics-hbars">
                    {topDomains.map((dom) => (
                      <div key={dom.domain} className="analytics-hbar-row">
                        <span className="analytics-hbar-name">{dom.domain}</span>
                        <span className="analytics-hbar-track">
                          <span
                            className="analytics-hbar-fill is-neutral"
                            style={{ width: `${(dom.count / maxDomain) * 100}%` }}
                          />
                        </span>
                        <span className="analytics-hbar-count">{dom.count}</span>
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}
            </div>

            {storage.largestPosts.length > 0 ? (
              <section className="analytics-section">
                <h3>Largest stored posts</h3>
                <div className="analytics-largest">
                  {storage.largestPosts.map((post) => (
                    <a
                      key={post.id}
                      href={post.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="analytics-largest-row"
                    >
                      <span className="analytics-largest-size">{formatBytes(post.bytes)}</span>
                      <span className="analytics-largest-author">@{post.handle}</span>
                      <span className="analytics-largest-text">{post.textPreview}</span>
                      <Icon name="arrowUpRight" size={12} />
                    </a>
                  ))}
                </div>
              </section>
            ) : null}
          </div>

          <div className="dialog-foot">
            <span className="field-hint">
              Serialized UTF-8 JSON size approximates IndexedDB record size before engine
              compression.
            </span>
            <div className="dialog-foot-right">
              <button type="button" className="btn btn-primary" onClick={() => onOpenChange(false)}>
                Done
              </button>
            </div>
          </div>
        </div>
      </GlassDialogContent>
    </GlassDialog>
  );
}
