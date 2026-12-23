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
    estimateSize: () => 340,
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
      const items = virtualizer.getVirtualItems();
      const first = items[0]?.index ?? -1;
      const last = items[items.length - 1]?.index ?? -1;
      if (selectedIndex < first || selectedIndex > last) {
        virtualizer.scrollToIndex(selectedIndex, { align: "auto" });
      }
    },
    [selectedIndex, virtualizer],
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
