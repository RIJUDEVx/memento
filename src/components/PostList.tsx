import { useCallback, useState } from "react";

import { useAppState, useController } from "@/components/AppContext";
import BrandMark from "@/components/BrandMark";
import Icon from "@/components/Icon";
import PostCard from "@/components/PostCard";
import { hasActiveFilters } from "@/lib/app-store";
import type { DerivedPost } from "@/lib/categorize";
import type { Category } from "@/lib/types";

const PAGE_SIZE = 60;

export default function PostList({
  visible,
  categories,
}: {
  visible: DerivedPost[];
  categories: readonly Category[];
}) {
  const controller = useController();
  const state = useAppState();
  const [limit, setLimit] = useState(PAGE_SIZE);

  const loadMore = useCallback(() => {
    setLimit((current) => Math.min(current + PAGE_SIZE, visible.length));
  }, [visible.length]);

  const sentinelRef = useCallback(
    (node: HTMLDivElement | null) => {
      if (!node) return;
      const observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) loadMore();
        },
        { rootMargin: "800px 0px" },
      );
      observer.observe(node);
      return () => observer.disconnect();
    },
    [loadMore],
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

  const selectedIndex = state.selectedPostId
    ? visible.findIndex((item) => item.post.id === state.selectedPostId)
    : -1;
  const effectiveLimit = Math.max(limit, selectedIndex >= 0 ? selectedIndex + 1 : 0);
  const shown = visible.slice(0, effectiveLimit);
  return (
    <>
      <ul className="feed" aria-label="Archived bookmarks">
        {shown.map((derived) => (
          <li key={derived.post.id}>
            <PostCard
              derived={derived}
              categories={categories}
              selected={state.selectedPostId === derived.post.id}
            />
          </li>
        ))}
      </ul>
      {effectiveLimit < visible.length ? (
        <div ref={sentinelRef} className="feed-sentinel" aria-hidden="true" />
      ) : null}
    </>
  );
}
