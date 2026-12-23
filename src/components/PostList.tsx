import { useVirtualizer } from "@tanstack/react-virtual";
import { type RefObject, useCallback } from "react";

import { useAppState, useController } from "@/components/AppContext";
import BrandMark from "@/components/BrandMark";
import Icon from "@/components/Icon";
import PostCard from "@/components/PostCard";
import { hasActiveFilters } from "@/lib/app-store";
import type { DerivedPost } from "@/lib/categorize";
import type { Category } from "@/lib/types";

export default function PostList({
  visible,
  categories,
  scrollRef,
}: {
  visible: DerivedPost[];
  categories: readonly Category[];
  scrollRef: RefObject<HTMLDivElement | null>;
}) {
  const controller = useController();
  const state = useAppState();

  const virtualizer = useVirtualizer({
    count: visible.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => estimatePostHeight(visible[index].post),
    overscan: 6,
    getItemKey: (index) => visible[index].post.id,
  });

  const selectedIndex = state.selectedPostId
    ? visible.findIndex((item) => item.post.id === state.selectedPostId)
    : -1;

  // Callback-ref identity changes when the selection changes, so React re-runs
  // it after render; use that moment to bring the selected row into view.
  const innerRef = useCallback(
    (node: HTMLUListElement | null) => {
      if (!node || selectedIndex < 0) return;
      const scrollElement = scrollRef.current;
      const items = virtualizer.getVirtualItems();
      const row = items.find((item) => item.index === selectedIndex);
      let visibleRow = false;
      if (row && scrollElement) {
        const viewTop = scrollElement.scrollTop;
        const viewBottom = viewTop + scrollElement.clientHeight;
        visibleRow = row.start >= viewTop && row.end <= viewBottom;
      }
      if (!visibleRow) {
        virtualizer.scrollToIndex(selectedIndex, { align: "auto" });
      }
    },
    [selectedIndex, scrollRef, virtualizer],
  );

  if (state.posts.length === 0) {
    return (
      <div className="empty-state empty-hero">
        <BrandMark size={52} />
        <h2>{state.progress.running ? "Reading your Bookmarks…" : "Your X Bookmarks, kept."}</h2>
        <p>
          Memento archives your Bookmarks on this device. If a post disappears from X, you can still
          read it here, and sort it into categories you can filter in one click.
        </p>
        {state.progress.running ? (
          <div className="empty-progress">
            <span className="spinner" aria-hidden="true" />
            <span>
              {state.progress.message ?? "Syncing…"}
              {state.progress.page > 0
                ? ` · page ${state.progress.page} · ${state.progress.found} found`
                : ""}
            </span>
          </div>
        ) : controller.canSync ? (
          <div className="empty-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void controller.sync()}
            >
              <Icon name="refresh" size={15} /> Sync Bookmarks
            </button>
            <span className="empty-note">Already signed in on x.com, nothing else to set up.</span>
          </div>
        ) : null}
      </div>
    );
  }

  if (visible.length === 0) {
    const filtered = hasActiveFilters(state.query);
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
            {state.query.category !== "all" ? (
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

  return (
    <ul
      ref={innerRef}
      className="feed feed-virtual"
      aria-label="Archived bookmarks"
      style={{ height: virtualizer.getTotalSize() }}
    >
      {virtualizer.getVirtualItems().map((virtualRow) => {
        const derived = visible[virtualRow.index];
        return (
          <li
            key={virtualRow.key}
            ref={virtualizer.measureElement}
            data-index={virtualRow.index}
            className="feed-row"
            style={{ transform: `translateY(${virtualRow.start}px)` }}
          >
            <PostCard
              derived={derived}
              categories={categories}
              selected={state.selectedPostId === derived.post.id}
            />
          </li>
        );
      })}
    </ul>
  );
}

function estimatePostHeight(post: DerivedPost["post"]): number {
  const text = post.text;
  const lines = text
    ? text.split("\n").reduce((sum, part) => sum + Math.max(1, Math.ceil(part.length / 88)), 0)
    : 0;
  // Most cards mount collapsed (6-line clamp), so cap the estimate there;
  // expanded cards re-measure to their real height when opened.
  let height = 118 + Math.min(lines, 8) * 22;
  if (post.quoted) {
    const qLines = Math.max(1, Math.ceil((post.quoted.text.length || 1) / 92));
    height += 74 + qLines * 20;
    if (post.quoted.media.length > 0) height += 120;
  }
  if (post.media.length === 1) height += 270;
  else if (post.media.length > 1) height += 190;
  if (post.links.length > 0) height += 34;
  return Math.min(920, Math.max(190, height + 12));
}
