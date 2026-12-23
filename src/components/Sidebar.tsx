import { memo, type ReactNode, useCallback, useMemo, useState } from "react";

import AnalyticsDialog from "@/components/AnalyticsDialog";
import { useAppSelector, useController } from "@/components/AppContext";
import BrandMark from "@/components/BrandMark";
import Icon from "@/components/Icon";
import { jsonByteLength } from "@/lib/analytics";
import { groupCategories, isPinnedCategory } from "@/lib/categorize";
import { formatBytes, formatSyncedAt } from "@/lib/format";
import { loadSettings, onSettingsChanged, saveSettings } from "@/lib/storage";
import type { ArchiveQuery, Category, FacetCounts, SyncMeta, SyncProgress } from "@/lib/types";
import {
  GlassMenu,
  GlassMenuContent,
  GlassMenuGroup,
  GlassMenuItem,
  GlassMenuLabel,
  GlassMenuSeparator,
  GlassMenuTrigger,
} from "@/ui/Menu";

type GroupKey = "apps" | "pinned" | "basics" | "topics";

const GROUP_TITLES: Record<GroupKey, string> = {
  apps: "Apps & projects",
  pinned: "Go-to",
  basics: "Basics",
  topics: "Topics",
};

function CategoryRow({
  category,
  active,
  count,
  onSelect,
  onEdit,
  onTogglePinned,
}: {
  category: Category;
  active: boolean;
  count: number;
  onSelect: () => void;
  onEdit: () => void;
  onTogglePinned: () => void;
}) {
  const pinned = isPinnedCategory(category);
  const [menuOpen, setMenuOpen] = useState(false);
  const [anchor, setAnchor] = useState({ x: 0, y: 0 });

  const openMenu = (x: number, y: number) => {
    setAnchor({ x, y });
    setMenuOpen(true);
  };

  return (
    <div
      onContextMenu={(event) => {
        event.preventDefault();
        openMenu(event.clientX, event.clientY);
      }}
    >
      <GlassMenu
        open={menuOpen}
        modal={false}
        onOpenChange={(open) => setMenuOpen(open)}
        onAction={(value) => {
          if (value === "edit") onEdit();
          else if (value === "pin") onTogglePinned();
          else if (value === "filter") onSelect();
        }}
      >
        <GlassMenuTrigger
          aria-hidden="true"
          tabIndex={-1}
          style={{
            position: "fixed",
            left: anchor.x,
            top: anchor.y,
            width: 1,
            height: 1,
            opacity: 0,
            pointerEvents: "none",
          }}
        />
        <button
          type="button"
          className={`nav-item ${active ? "is-active" : ""}`}
          aria-pressed={active}
          onClick={onSelect}
          onKeyDown={(event) => {
            if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
              event.preventDefault();
              const rect = event.currentTarget.getBoundingClientRect();
              openMenu(rect.left + 12, rect.bottom - 4);
            }
          }}
        >
          <span className="cat-dot" data-color={category.color} />
          <span className="nav-label">{category.name}</span>
          <span className="nav-count">{count}</span>
        </button>
        <GlassMenuContent side="bottom" align="start" sideOffset={4} className="cat-menu">
          <GlassMenuGroup>
            <GlassMenuLabel>{category.name}</GlassMenuLabel>
            <GlassMenuItem value="filter">Filter posts</GlassMenuItem>
            <GlassMenuItem value="pin">
              {pinned ? "Unpin from Go-to" : "Pin to Go-to"}
            </GlassMenuItem>
            <GlassMenuSeparator />
            <GlassMenuItem value="edit">Edit category…</GlassMenuItem>
          </GlassMenuGroup>
        </GlassMenuContent>
      </GlassMenu>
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
  const posts = useAppSelector((s) => s.posts);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [analyticsOpen, setAnalyticsOpen] = useState(false);
  const estimatedBytes = useMemo(
    () =>
      jsonByteLength(posts) +
      jsonByteLength(categories) +
      (syncMeta ? jsonByteLength(syncMeta) : 0),
    [posts, categories, syncMeta],
  );
  const allActive = query.category === "all";
  const lastSuccess = syncMeta?.bookmarks.lastSuccessAt ?? 0;
  const syncError = syncMeta?.bookmarks.lastError ?? null;
  const groups = groupCategories(categories);

  const navRef = useCallback((node: HTMLElement | null) => {
    if (!node) return;
    let alive = true;
    const apply = (keys: readonly string[]) => {
      if (!alive) return;
      setCollapsed(Object.fromEntries(keys.map((key) => [key, true])));
    };
    loadSettings()
      .then((settings) => apply(settings.collapsedGroups))
      .catch(() => {});
    const stop = onSettingsChanged((settings) => apply(settings.collapsedGroups));
    return () => {
      alive = false;
      stop();
    };
  }, []);

  const toggleGroup = (key: GroupKey) => {
    const nextCollapsed = { ...collapsed };
    if (nextCollapsed[key]) delete nextCollapsed[key];
    else nextCollapsed[key] = true;
    setCollapsed(nextCollapsed);
    const keys = Object.keys(nextCollapsed).filter((item) => nextCollapsed[item]);
    void loadSettings()
      .then((current) => saveSettings({ ...current, collapsedGroups: keys }))
      .catch(() => {});
  };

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
        onTogglePinned={() => void controller.toggleCategoryPinned(category)}
      />
    ));

  const groupSection = (key: GroupKey, rows: readonly Category[], extra?: ReactNode) => {
    if (rows.length === 0 && !extra) return null;
    const isCollapsed = Boolean(collapsed[key]);
    return (
      <>
        <button
          type="button"
          className="nav-subheading group-toggle"
          aria-expanded={!isCollapsed}
          onClick={() => toggleGroup(key)}
        >
          <span className={`group-chevron ${isCollapsed ? "is-collapsed" : ""}`} aria-hidden="true">
            <Icon name="arrowDown" size={12} />
          </span>
          <span>{GROUP_TITLES[key]}</span>
        </button>
        {isCollapsed ? null : (
          <>
            {extra}
            {renderRows(rows)}
          </>
        )}
      </>
    );
  };

  const uncategorizedRow =
    facets.uncategorized > 0 || query.category === "uncategorized" ? (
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
    ) : null;

  return (
    <aside className="sidebar">
      <header className="brand">
        <BrandMark />
        <div>
          <h1>Memento</h1>
          <p>Your X History, kept.</p>
        </div>
      </header>

      <nav ref={navRef} className="side-nav" aria-label="Archive views">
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

          {groupSection("apps", groups.apps)}
          {groupSection("pinned", groups.pinned)}
          {groupSection("basics", groups.basics, uncategorizedRow ?? undefined)}
          {groupSection("topics", groups.topics)}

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
        <button
          type="button"
          className="storage-trigger"
          onClick={() => setAnalyticsOpen(true)}
          title="View storage usage and archive analytics"
        >
          <Icon name="database" size={13} />
          <span className="storage-trigger-label">Storage &amp; analytics</span>
          <span className="nav-count">{formatBytes(estimatedBytes)}</span>
        </button>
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
      {analyticsOpen ? (
        <AnalyticsDialog
          open={analyticsOpen}
          onOpenChange={setAnalyticsOpen}
          posts={posts}
          categories={categories}
          syncMeta={syncMeta}
        />
      ) : null}
    </aside>
  );
}

export default memo(Sidebar);
