import { memo } from "react";

import { useController } from "@/components/AppContext";
import BrandMark from "@/components/BrandMark";
import Icon from "@/components/Icon";
import { groupCategories } from "@/lib/categorize";
import { formatSyncedAt } from "@/lib/format";
import type { ArchiveQuery, Category, FacetCounts, SyncMeta, SyncProgress } from "@/lib/types";

function CategoryRow({
  category,
  active,
  count,
  onSelect,
  onEdit,
}: {
  category: Category;
  active: boolean;
  count: number;
  onSelect: () => void;
  onEdit: () => void;
}) {
  return (
    <div className="cat-row">
      <button
        type="button"
        className="icon-button cat-edit"
        aria-label={`Edit ${category.name}`}
        title={`Edit ${category.name}`}
        onClick={onEdit}
      >
        <Icon name="edit" size={13} />
      </button>
      <button
        type="button"
        className={`nav-item ${active ? "is-active" : ""}`}
        aria-pressed={active}
        onClick={onSelect}
      >
        <span className="cat-dot" data-color={category.color} />
        <span className="nav-label">{category.name}</span>
        <span className="nav-count">{count}</span>
      </button>
    </div>
  );
}

function Sidebar({
  facets,
  query,
  postCount,
  categories,
  syncMeta,
  progress,
}: {
  facets: FacetCounts;
  query: ArchiveQuery;
  postCount: number;
  categories: readonly Category[];
  syncMeta: SyncMeta | null;
  progress: SyncProgress;
}) {
  const controller = useController();
  const allActive = query.category === "all";
  const lastSuccess = syncMeta?.bookmarks.lastSuccessAt ?? 0;
  const syncError = syncMeta?.bookmarks.lastError ?? null;
  const groups = groupCategories(categories);

  const renderRows = (rows: readonly Category[]) =>
    rows.map((category) => (
      <CategoryRow
        key={category.id}
        category={category}
        active={query.category === category.id}
        count={facets.categories[category.id] ?? 0}
        onSelect={() =>
          controller.setQuery({
            category: query.category === category.id ? "all" : category.id,
          })
        }
        onEdit={() => controller.openCategoryDialog(category)}
      />
    ));

  return (
    <aside className="sidebar">
      <header className="brand">
        <BrandMark />
        <div>
          <h1>Memento</h1>
          <p>Your X History, kept.</p>
        </div>
      </header>

      <nav className="side-nav" aria-label="Archive views">
        <div className="nav-section">
          <p className="nav-heading">Bookmarks</p>
          <button
            type="button"
            className={`nav-item ${allActive ? "is-active" : ""}`}
            aria-current={allActive ? "page" : undefined}
            onClick={() => controller.showAllPosts()}
          >
            <Icon name="bookmark" size={15} />
            <span className="nav-label">All bookmarks</span>
            <span className="nav-count">{postCount}</span>
          </button>
        </div>

        <div className="nav-section">
          <div className="nav-heading-row">
            <p className="nav-heading">Categories</p>
            <button
              type="button"
              className="icon-button sidebar-add"
              aria-label="New category"
              title="New category"
              onClick={() => controller.openCategoryDialog()}
            >
              <Icon name="plus" size={15} />
            </button>
          </div>

          {groups.apps.length > 0 ? (
            <>
              <p className="nav-subheading">Apps &amp; projects</p>
              {renderRows(groups.apps)}
            </>
          ) : null}

          {groups.pinned.length > 0 ? (
            <>
              <p className="nav-subheading">Go-to</p>
              {renderRows(groups.pinned)}
            </>
          ) : null}

          <p className="nav-subheading">Basics</p>
          {facets.uncategorized > 0 || query.category === "uncategorized" ? (
            <button
              type="button"
              className={`nav-item ${query.category === "uncategorized" ? "is-active" : ""}`}
              aria-pressed={query.category === "uncategorized"}
              onClick={() =>
                controller.setQuery({
                  category: query.category === "uncategorized" ? "all" : "uncategorized",
                })
              }
            >
              <Icon name="sparkles" size={15} />
              <span className="nav-label">Uncategorized</span>
              <span className="nav-count">{facets.uncategorized}</span>
            </button>
          ) : null}
          {renderRows(groups.basics)}

          {groups.topics.length > 0 ? (
            <>
              <p className="nav-subheading">Topics</p>
              {renderRows(groups.topics)}
            </>
          ) : null}

          {categories.length === 0 ? (
            <p className="nav-hint">
              Make a category with keywords, authors or domains and matching posts sort themselves.
              Pin the ones you reach for most.
            </p>
          ) : null}
        </div>
      </nav>

      <footer className="sidebar-foot">
        {progress.running ? (
          <p className="sync-state is-running">
            <span className="spinner" aria-hidden="true" /> {progress.message ?? "Syncing…"}
          </p>
        ) : syncError ? (
          <p className="sync-state" title={syncError}>
            <Icon name="alert" size={13} /> {formatSyncedAt(lastSuccess > 0 ? lastSuccess : null)}
            <span className="sync-warn"> · needs attention</span>
          </p>
        ) : lastSuccess > 0 ? (
          <p className="sync-state">
            <Icon name="clock" size={13} /> {formatSyncedAt(lastSuccess)}
          </p>
        ) : (
          <p className="sync-state muted">
            <Icon name="clock" size={13} /> Not synced yet
          </p>
        )}
        <p className="shortcut-hint">
          <kbd>/</kbd> search <kbd>j</kbd>
          <kbd>k</kbd> move
        </p>
        <p className="shortcut-hint">
          <kbd>c</kbd> categorize <kbd>o</kbd> open
        </p>
        <p className="local-note">
          <Icon name="tick" size={12} /> Bookmarks only · stored on this device
        </p>
      </footer>
    </aside>
  );
}

export default memo(Sidebar);
