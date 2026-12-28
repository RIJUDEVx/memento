import { useVirtualizer } from "@tanstack/react-virtual";
import { useCallback, useMemo, useRef } from "react";

import { useAppSelector, useController } from "@/components/AppContext";
import BrandMark from "@/components/BrandMark";
import Icon from "@/components/Icon";
import PostCard from "@/components/PostCard";
import { hasActiveFilters } from "@/lib/app-store";
import type { DerivedPost } from "@/lib/categorize";
import type { Category, MediaItem } from "@/lib/types";

function EmptyArchiveState() {
  const controller = useController();
  const progress = useAppSelector((state) => state.progress);
  return (
    <div className="empty-state empty-hero">
      <BrandMark size={52} />
      <h2>{progress.running ? "Reading your Bookmarks…" : "Your X Bookmarks, kept."}</h2>
      <p>
        Memento archives your Bookmarks on this device. If a post disappears from X, you can still
        read it here, and sort it into categories you can filter in one click.
      </p>
      {progress.running ? (
        <div className="empty-progress">
          <span className="spinner" aria-hidden="true" />
          <span>
            {progress.message ?? "Syncing…"}
            {progress.page > 0 ? ` · page ${progress.page} · ${progress.found} found` : ""}
          </span>
        </div>
      ) : controller.canSync ? (
        <div className="empty-actions">
          <button type="button" className="btn btn-primary" onClick={() => void controller.sync()}>
            <Icon name="refresh" size={15} /> Sync Bookmarks
          </button>
          <span className="empty-note">Already signed in on x.com, nothing else to set up.</span>
        </div>
      ) : null}
    </div>
  );
}

function EmptyFilteredState() {
  const controller = useController();
  const query = useAppSelector((state) => state.query);
  const filtered = hasActiveFilters(query);
  return (
    <div className="empty-state">
      <Icon name="search" size={30} />
      <h2>{filtered ? "No posts match" : "Nothing in this view yet"}</h2>
      <p>
        {filtered
          ? "Try a shorter search, or clear the filters to see the rest of your archive."
          : "Posts that match this view will appear here."}
      </p>
      {filtered ? (
        <div className="empty-actions">
          <button type="button" className="btn" onClick={() => controller.clearFilters()}>
            Clear filters
          </button>
          {query.category !== "all" ? (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => controller.setQuery({ category: "all" })}
            >
              Show all categories
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export default function PostList({
  visible,
  categories,
  scrollElement,
  resetKey,
  highlightRegex = null,
}: {
  visible: DerivedPost[];
  categories: readonly Category[];
  scrollElement: HTMLDivElement | null;
  resetKey?: string;
  highlightRegex?: RegExp | null;
}) {
  const hasPosts = useAppSelector((state) => state.posts.length > 0);
  const selectedPostId = useAppSelector((state) => state.selectedPostId);

  const categoriesById = useMemo(
    () => new Map(categories.map((category) => [category.id, category])),
    [categories],
  );

  const cardWidth = useMemo(() => {
    const scrollerWidth = scrollElement?.clientWidth ?? 1024;
    const feedPadding = scrollerWidth <= 900 ? 28 : 48;
    return Math.max(240, Math.min(860, scrollerWidth - feedPadding) - 38);
  }, [scrollElement]);

  const virtualizer = useVirtualizer({
    count: visible.length,
    getScrollElement: () => scrollElement,
    estimateSize: (index) => estimatePostHeight(visible[index].post, cardWidth),
    overscan: 3,
    useFlushSync: false,
    directDomUpdates: true,
    getItemKey: (index) => visible[index].post.id,
  });

  const prevResetKeyRef = useRef(resetKey);
  const selectedIndex = useMemo(
    () => (selectedPostId ? visible.findIndex((item) => item.post.id === selectedPostId) : -1),
    [selectedPostId, visible],
  );

  // Callback-ref identity changes when the selection changes, so React re-runs
  // it after render; attach the virtualizer containerRef for direct DOM
  // sizing/positioning and bring the selected row into view.
  const innerRef = useCallback(
    (node: HTMLUListElement | null) => {
      if (!node) return;
      virtualizer.containerRef(node);
      if (resetKey !== undefined && prevResetKeyRef.current !== resetKey) {
        prevResetKeyRef.current = resetKey;
        if (scrollElement) scrollElement.scrollTop = 0;
        virtualizer.scrollToOffset(0);
        return;
      }
      if (selectedIndex < 0) return;
      const scrollEl = scrollElement;
      const items = virtualizer.getVirtualItems();
      const row = items.find((item) => item.index === selectedIndex);
      let visibleRow = false;
      if (row && scrollEl) {
        const viewTop = scrollEl.scrollTop;
        const viewBottom = viewTop + scrollEl.clientHeight;
        visibleRow = row.start >= viewTop && row.end <= viewBottom;
      }
      if (!visibleRow) {
        virtualizer.scrollToIndex(selectedIndex, { align: "auto" });
      }
    },
    [selectedIndex, scrollElement, virtualizer, resetKey],
  );

  if (!hasPosts) {
    return <EmptyArchiveState />;
  }

  if (visible.length === 0) {
    return <EmptyFilteredState />;
  }

  return (
    <ul ref={innerRef} className="feed feed-virtual" aria-label="Archived bookmarks">
      {virtualizer.getVirtualItems().map((virtualRow) => {
        const derived = visible[virtualRow.index];
        return (
          <li
            key={virtualRow.key}
            ref={virtualizer.measureElement}
            data-index={virtualRow.index}
            className="feed-row"
          >
            <PostCard
              derived={derived}
              categories={categories}
              categoriesById={categoriesById}
              selected={selectedPostId === derived.post.id}
              highlightRegex={highlightRegex}
            />
          </li>
        );
      })}
    </ul>
  );
}

function estimateMediaHeight(media: readonly MediaItem[], width: number, compact: boolean): number {
  if (media.length === 0) return 0;
  const gridWidth = compact ? Math.min(380, width) : width;
  if (media.length === 1) {
    const item = media[0];
    const ratio =
      item.width && item.height && item.width > 0 && item.height > 0
        ? Math.min(16 / 9, Math.max(4 / 5, item.width / item.height))
        : 16 / 9;
    return Math.min(compact ? 260 : 360, gridWidth / ratio);
  }
  const colWidth = (gridWidth - 6) / 2;
  if (media.length === 2) return colWidth * (5 / 4);
  return colWidth * (10 / 16) * 2 + 6;
}

function estimateLines(text: string, charsPerLine: number): number {
  if (!text) return 0;
  let lines = 0;
  let start = 0;
  while (start <= text.length) {
    const newline = text.indexOf("\n", start);
    const end = newline === -1 ? text.length : newline;
    lines += Math.max(1, Math.ceil((end - start) / charsPerLine));
    if (newline === -1) break;
    start = newline + 1;
  }
  return lines;
}

function estimatePostHeight(post: DerivedPost["post"], cardWidth: number): number {
  // Base chrome: card padding/border (32) + head (38) + gaps (22) + footer (26) + row bottom pad (12).
  let height = 130;
  const charsPerLine = Math.max(36, Math.floor(cardWidth / 7.6));
  if (post.text) {
    const lines = estimateLines(post.text, charsPerLine);
    const clamped = Math.min(lines, 6);
    height += 11 + clamped * 22.5;
    if (post.text.length > 280 || lines > 6) height += 24;
  }
  if (post.quoted) {
    const qWidth = Math.max(200, cardWidth - 26);
    const qLines = estimateLines(post.quoted.text, Math.max(32, Math.floor(qWidth / 7.0)));
    height += 11 + 52 + Math.min(qLines, 4) * 19.5;
    if (post.quoted.text.length > 180 || qLines > 4) height += 22;
    if (post.quoted.media.length > 0) {
      height += 8 + estimateMediaHeight(post.quoted.media, qWidth, true);
    }
  }
  if (post.media.length > 0) {
    height += 11 + estimateMediaHeight(post.media, cardWidth, false);
  }
  if (post.links.length > 0) height += 39;
  return Math.round(Math.max(160, height));
}
