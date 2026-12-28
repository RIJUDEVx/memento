import { memo, useCallback, useState } from "react";

import AgentDialog from "@/components/AgentDialog";
import { useAppSelector, useController } from "@/components/AppContext";
import Icon from "@/components/Icon";
import { buildArchiveSnapshot, formatPostsMarkdown } from "@/lib/agent-tools";
import { hasFacetFilters } from "@/lib/app-store";
import type { DerivedPost } from "@/lib/categorize";
import { xPostUrl } from "@/lib/format";
import { FOCUS_SEARCH_EVENT } from "@/lib/shortcuts";
import type { FacetCounts, MediaFilter, SortOrder } from "@/lib/types";
import {
  GlassMenu,
  GlassMenuContent,
  GlassMenuGroup,
  GlassMenuItem,
  GlassMenuLabel,
  GlassMenuTrigger,
} from "@/ui/Menu";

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
  { value: "relevance", label: "Best match" },
];

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function downloadText(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Toolbar({ facets, visible }: { facets: FacetCounts; visible: readonly DerivedPost[] }) {
  const controller = useController();
  const [agentOpen, setAgentOpen] = useState(false);
  const visibleCount = visible.length;
  const { query, categories, posts, progress, syncMeta } = useAppSelector(
    (s) => ({
      query: s.query,
      categories: s.categories,
      posts: s.posts,
      progress: s.progress,
      syncMeta: s.syncMeta,
    }),
    (a, b) =>
      a.query === b.query &&
      a.categories === b.categories &&
      a.posts === b.posts &&
      a.progress === b.progress &&
      a.syncMeta === b.syncMeta,
  );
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

  let title = "All posts";
  if (query.category === "uncategorized") title = "Uncategorized";
  else if (selectedCategory) title = selectedCategory.name;
  const hasErrors = Boolean(syncMeta?.bookmarks.lastError);

  const exportSnapshot = () => {
    const snapshot = buildArchiveSnapshot(posts, categories, syncMeta);
    downloadText(
      `memento-archive-${todayIso()}.json`,
      `${JSON.stringify(snapshot, null, 2)}\n`,
      "application/json",
    );
  };
  const viewMarkdown = () =>
    formatPostsMarkdown(visible, categories, {
      title: `${title} (${visible.length})`,
    });
  const viewJson = () => {
    const categoriesById = new Map(categories.map((cat) => [cat.id, cat]));
    return JSON.stringify(
      visible.map((item) => ({
        id: item.post.id,
        url: xPostUrl(item.post.author.handle, item.post.id),
        author: `@${item.post.author.handle}`,
        name: item.post.author.name,
        createdAt: new Date(item.post.createdAt).toISOString(),
        text: item.post.text,
        categories: item.categories.map((id) => categoriesById.get(id)?.name ?? id),
        links: item.post.links.map((link) => link.url),
        quoted: item.post.quoted
          ? { author: `@${item.post.quoted.author.handle}`, text: item.post.quoted.text }
          : null,
      })),
      null,
      2,
    );
  };
  const handleAgentAction = (value: string) => {
    if (value === "copy-md") void controller.copyLink(viewMarkdown());
    else if (value === "copy-json") void controller.copyLink(viewJson());
    else if (value === "export-md") {
      downloadText(`memento-view-${todayIso()}.md`, `${viewMarkdown()}\n`, "text/markdown");
    } else if (value === "export-snapshot") exportSnapshot();
    else if (value === "settings") setAgentOpen(true);
  };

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
            placeholder="Search bookmarks, from:, domain:, has:…"
            title='Supports "exact phrase", -exclude, @handle, #tag, from:, domain:, has:video|image|links|quote, is:removed'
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

        <GlassMenu onAction={handleAgentAction}>
          <GlassMenuTrigger
            className="btn"
            aria-label="Agent and export options"
            title="Agent access, MCP, and export"
          >
            <Icon name="bot" size={15} /> Agent
          </GlassMenuTrigger>
          <GlassMenuContent side="bottom" align="end" sideOffset={6} className="sync-menu">
            <GlassMenuGroup>
              <GlassMenuLabel>Current view ({visibleCount})</GlassMenuLabel>
              <GlassMenuItem value="copy-md">Copy as Markdown</GlassMenuItem>
              <GlassMenuItem value="copy-json">Copy as JSON</GlassMenuItem>
              <GlassMenuItem value="export-md">Export Markdown digest</GlassMenuItem>
            </GlassMenuGroup>
            <GlassMenuGroup>
              <GlassMenuLabel>Agents &amp; MCP</GlassMenuLabel>
              <GlassMenuItem value="export-snapshot">Export snapshot (JSON)</GlassMenuItem>
              <GlassMenuItem value="settings">Agent access &amp; MCP…</GlassMenuItem>
            </GlassMenuGroup>
          </GlassMenuContent>
        </GlassMenu>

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
            <div className="sync-split">
              <button
                type="button"
                className="btn btn-primary sync-btn"
                title="Sync new bookmarks (stops when reaching posts already archived)"
                onClick={() => void controller.sync()}
              >
                <Icon name="refresh" size={15} /> Sync
              </button>
              <GlassMenu
                onAction={(value) => {
                  if (value === "quick") void controller.sync();
                  else if (value === "full") void controller.sync({ full: true });
                }}
              >
                <GlassMenuTrigger
                  className="btn btn-primary sync-btn-more"
                  aria-label="More sync options"
                  title="More sync options"
                >
                  <Icon name="arrowDown" size={14} />
                </GlassMenuTrigger>
                <GlassMenuContent side="bottom" align="end" sideOffset={6} className="sync-menu">
                  <GlassMenuGroup>
                    <GlassMenuLabel>Sync mode</GlassMenuLabel>
                    <GlassMenuItem value="quick">Sync new posts</GlassMenuItem>
                    <GlassMenuItem value="full">Full sync (check all &amp; removals)</GlassMenuItem>
                  </GlassMenuGroup>
                </GlassMenuContent>
              </GlassMenu>
            </div>
          )
        ) : null}
      </div>
      <AgentDialog open={agentOpen} onOpenChange={setAgentOpen} onExportSnapshot={exportSnapshot} />
    </header>
  );
}

export default memo(Toolbar);
