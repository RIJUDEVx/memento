import { useCallback } from "react";

import { useAppState, useController } from "@/components/AppContext";
import Icon from "@/components/Icon";
import { hasFacetFilters } from "@/lib/app-store";
import { FOCUS_SEARCH_EVENT } from "@/lib/shortcuts";
import type { FacetCounts, MediaFilter, SortOrder } from "@/lib/types";

const MEDIA_OPTIONS: { value: MediaFilter; label: string }[] = [
  { value: "any", label: "All media" },
  { value: "media", label: "Has media" },
  { value: "video", label: "Video or GIF" },
  { value: "image", label: "Photo" },
  { value: "links", label: "Has links" },
  { value: "none", label: "Text only" },
];

const SORT_OPTIONS: { value: SortOrder; label: string }[] = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "saved", label: "Recently archived" },
  { value: "popular", label: "Most liked" },
];

export default function Toolbar({
  facets,
  visibleCount,
}: {
  facets: FacetCounts;
  visibleCount: number;
}) {
  const controller = useController();
  const { query, categories, progress, syncMeta } = useAppState();
  const selectedCategory =
    query.category !== "all" && query.category !== "uncategorized"
      ? (categories.find((category) => category.id === query.category) ?? null)
      : null;

  const focusSearchRef = useCallback((node: HTMLInputElement | null) => {
    if (!node) return;
    const focus = () => {
      node.focus();
      node.select();
    };
    window.addEventListener(FOCUS_SEARCH_EVENT, focus);
    return () => window.removeEventListener(FOCUS_SEARCH_EVENT, focus);
  }, []);

  const titleParts: string[] = [];
  if (query.source !== "all") titleParts.push(query.source === "bookmarks" ? "Bookmarks" : "Likes");
  if (query.category === "uncategorized") titleParts.push("Uncategorized");
  else if (selectedCategory) titleParts.push(selectedCategory.name);
  const title = titleParts.length > 0 ? titleParts.join(" · ") : "All posts";
  const hasErrors = Boolean(syncMeta?.bookmarks.lastError || syncMeta?.likes.lastError);

  return (
    <header className="toolbar">
      <div className="toolbar-heading">
        <div className="heading-line">
          <h2>{title}</h2>
          {selectedCategory ? (
            <button
              type="button"
              className="icon-button"
              aria-label={`Edit ${selectedCategory.name}`}
              title="Edit category"
              onClick={() => controller.openCategoryDialog(selectedCategory)}
            >
              <Icon name="edit" size={15} />
            </button>
          ) : null}
        </div>
        <p className="heading-sub">
          {visibleCount} {visibleCount === 1 ? "post" : "posts"}
          {query.search.trim() ? ` matching “${query.search.trim()}”` : ""}
          {hasErrors && !progress.running ? (
            <span
              className="heading-warn"
              title="The last sync did not finish. Press Sync to try again."
            >
              {" "}
              · last sync incomplete
            </span>
          ) : null}
        </p>
      </div>

      <div className="toolbar-controls">
        <div className="search-box">
          <Icon name="search" size={15} />
          <input
            ref={focusSearchRef}
            type="search"
            className="search-input"
            aria-label="Search posts"
            placeholder="Search posts, authors, links…"
            value={query.search}
            onChange={(event) => controller.setQuery({ search: event.target.value })}
            onKeyDown={(event) => {
              if (event.key !== "Escape") return;
              event.stopPropagation();
              if (query.search) controller.setQuery({ search: "" });
              else event.currentTarget.blur();
            }}
          />
          {query.search ? (
            <button
              type="button"
              className="search-clear"
              aria-label="Clear search"
              onClick={() => controller.setQuery({ search: "" })}
            >
              <Icon name="cancel" size={13} />
            </button>
          ) : (
            <kbd className="search-kbd">/</kbd>
          )}
        </div>

        <label className="select-field">
          <span className="sr-only">Author</span>
          <select
            aria-label="Author"
            value={query.author}
            onChange={(event) => controller.setQuery({ author: event.target.value })}
          >
            <option value="">All authors</option>
            {facets.authors.map((author) => (
              <option key={author.handle} value={author.handle}>
                {author.name} (@{author.handle}) · {author.count}
              </option>
            ))}
          </select>
          <Icon name="arrowDown" size={13} />
        </label>

        <label className="select-field">
          <span className="sr-only">Media</span>
          <select
            aria-label="Media"
            value={query.media}
            onChange={(event) => controller.setQuery({ media: event.target.value as MediaFilter })}
          >
            {MEDIA_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <Icon name="arrowDown" size={13} />
        </label>

        <label className="select-field">
          <span className="sr-only">Sort</span>
          <select
            aria-label="Sort"
            value={query.sort}
            onChange={(event) => controller.setQuery({ sort: event.target.value as SortOrder })}
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <Icon name="arrowDown" size={13} />
        </label>

        <button
          type="button"
          className={`btn btn-chip ${query.removedOnly ? "is-active" : ""}`}
          aria-pressed={query.removedOnly}
          title="Only posts no longer in your History"
          onClick={() => controller.setQuery({ removedOnly: !query.removedOnly })}
        >
          <Icon name="alert" size={14} /> Removed
        </button>

        {hasFacetFilters(query) ? (
          <button type="button" className="btn btn-ghost" onClick={() => controller.clearFilters()}>
            Clear filters
          </button>
        ) : null}

        {controller.canSync ? (
          progress.running ? (
            <button
              type="button"
              className="btn sync-btn is-running"
              onClick={() => controller.cancelSync()}
              aria-label="Stop sync"
              title="Stop sync"
            >
              <span className="spinner" aria-hidden="true" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary sync-btn"
              onClick={() => void controller.sync()}
            >
              <Icon name="refresh" size={15} /> Sync
            </button>
          )
        ) : null}
      </div>
    </header>
  );
}
