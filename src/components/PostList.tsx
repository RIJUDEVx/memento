import { useAppState, useController } from "@/components/AppContext";
import BrandMark from "@/components/BrandMark";
import Icon from "@/components/Icon";
import PostCard from "@/components/PostCard";
import { hasActiveFilters } from "@/lib/app-store";
import type { DerivedPost } from "@/lib/categorize";

export default function PostList({ visible }: { visible: DerivedPost[] }) {
  const controller = useController();
  const state = useAppState();

  if (state.posts.length === 0) {
    return (
      <div className="empty-state empty-hero">
        <BrandMark size={52} />
        <h2>{state.progress.running ? "Reading your History…" : "Your X History, kept."}</h2>
        <p>
          Memento archives the posts from your Bookmarks and Likes on this device. If a post
          disappears from X, you can still read it here — and sort it into categories you can filter
          in one click.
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
              <Icon name="refresh" size={15} /> Sync History
            </button>
            <span className="empty-note">Already signed in on x.com — nothing else to set up.</span>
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
            {state.query.source !== "all" ? (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => controller.setQuery({ source: "all" })}
              >
                Show Bookmarks and Likes
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <ul className="feed" aria-label="Archived posts">
      {visible.map((derived) => (
        <li key={derived.post.id}>
          <PostCard derived={derived} selected={state.selectedPostId === derived.post.id} />
        </li>
      ))}
    </ul>
  );
}
