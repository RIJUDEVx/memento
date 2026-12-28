import { useState } from "react";

import CopyButton from "@/components/CopyButton";
import Icon from "@/components/Icon";
import {
  extractResultMarkdown,
  formatDurationMs,
  isSafeExternalUrl,
  suggestDownloadFilename,
} from "@/lib/agent-console";
import type { AgentToolName } from "@/lib/agent-tools";
import { formatBytes, formatCompact, formatPostTime } from "@/lib/format";

type ViewMode = "formatted" | "markdown" | "json";

interface PostDrilldown {
  onInspectPost(id: string): void;
  onFindSimilar(id: string): void;
  onSearchCategory(categoryId: string): void;
  onSearchDomain(domain: string): void;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function downloadFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function PostResultCard({
  post,
  score,
  reasons,
  drilldown,
}: {
  post: Record<string, unknown>;
  score?: number;
  reasons?: string[];
  drilldown: PostDrilldown;
}) {
  const id = typeof post.id === "string" ? post.id : "";
  const url = typeof post.url === "string" && isSafeExternalUrl(post.url) ? post.url : null;
  const author = asRecord(post.author);
  const name = typeof author?.name === "string" ? author.name : "Unknown";
  const handle = typeof author?.handle === "string" ? author.handle : "";
  const text = typeof post.text === "string" ? post.text : "";
  const createdMs = typeof post.createdAt === "string" ? Date.parse(post.createdAt) : NaN;
  const categories = Array.isArray(post.categories) ? post.categories : [];
  const likes = typeof post.likes === "number" ? post.likes : null;
  const reposts = typeof post.reposts === "number" ? post.reposts : null;
  const bookmarks = typeof post.bookmarks === "number" ? post.bookmarks : null;
  const removed = post.removed === true;

  return (
    <article className="agent-res-card">
      <div className="agent-res-card-head">
        <div className="agent-res-author">
          <strong>{name}</strong>
          {handle ? <span className="author-handle">@{handle}</span> : null}
          {Number.isFinite(createdMs) ? (
            <span className="agent-meta-text">· {formatPostTime(createdMs)}</span>
          ) : null}
          {removed ? <span className="removed-pill">Removed</span> : null}
        </div>
        {score !== undefined ? <span className="agent-meta-pill">score {score}</span> : null}
      </div>

      {text ? <p className="agent-res-text">{text}</p> : null}

      {reasons && reasons.length > 0 ? (
        <p className="agent-res-reasons">{reasons.join(" · ")}</p>
      ) : null}

      <div className="agent-res-foot">
        <div className="agent-res-chips">
          {categories.map((entry, idx) => {
            const cat = asRecord(entry);
            const catId = typeof cat?.id === "string" ? cat.id : String(idx);
            const catName = typeof cat?.name === "string" ? cat.name : catId;
            return (
              <button
                key={catId}
                type="button"
                className="agent-res-chip"
                onClick={() => drilldown.onSearchCategory(catId)}
              >
                {catName}
              </button>
            );
          })}
          {likes !== null ? (
            <span className="agent-meta-text">
              {formatCompact(likes)} likes
              {reposts !== null ? ` · ${formatCompact(reposts)} reposts` : ""}
              {bookmarks !== null ? ` · ${formatCompact(bookmarks)} saves` : ""}
            </span>
          ) : null}
        </div>
        <div className="agent-res-actions">
          {id ? (
            <>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => drilldown.onInspectPost(id)}
              >
                Full
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => drilldown.onFindSimilar(id)}
              >
                Similar
              </button>
            </>
          ) : null}
          {url ? (
            <a
              className="btn btn-ghost btn-sm"
              href={url}
              target="_blank"
              rel="noreferrer noopener"
            >
              Open <Icon name="arrowUpRight" size={12} />
            </a>
          ) : null}
        </div>
      </div>
    </article>
  );
}

function FormattedStats({
  data,
  drilldown,
}: {
  data: Record<string, unknown>;
  drilldown: PostDrilldown;
}) {
  const media = asRecord(data.media);
  const groups = asRecord(data.groups);
  const topAuthors = Array.isArray(data.topAuthors) ? data.topAuthors : [];

  const kpis: Array<{ label: string; value: number }> = [
    { label: "Total", value: Number(data.totalPosts ?? 0) },
    { label: "Active", value: Number(data.activePosts ?? 0) },
    { label: "Removed", value: Number(data.removedPosts ?? 0) },
    { label: "Uncategorized", value: Number(data.uncategorizedPosts ?? 0) },
    { label: "With media", value: Number(media?.withMedia ?? 0) },
    { label: "With links", value: Number(media?.withLinks ?? 0) },
  ];

  return (
    <div className="agent-formatted">
      <div className="agent-kpi-grid">
        {kpis.map((kpi) => (
          <div key={kpi.label} className="agent-kpi-card">
            <span className="agent-kpi-label">{kpi.label}</span>
            <strong className="agent-kpi-value">{formatCompact(kpi.value)}</strong>
          </div>
        ))}
      </div>

      {groups ? (
        <div className="agent-res-section">
          <span className="field-label">Categories (click to search)</span>
          <div className="agent-res-chips">
            {Object.values(groups)
              .flatMap((list) => (Array.isArray(list) ? list : []))
              .map((entry, idx) => {
                const cat = asRecord(entry);
                const id = typeof cat?.id === "string" ? cat.id : String(idx);
                const name = typeof cat?.name === "string" ? cat.name : id;
                const count = typeof cat?.count === "number" ? cat.count : 0;
                if (count === 0) return null;
                return (
                  <button
                    key={id}
                    type="button"
                    className="agent-res-chip"
                    onClick={() => drilldown.onSearchCategory(id)}
                  >
                    <span>{name}</span>
                    <span className="agent-res-chip-count">{count}</span>
                  </button>
                );
              })}
          </div>
        </div>
      ) : null}

      {topAuthors.length > 0 ? (
        <div className="agent-res-section">
          <span className="field-label">Top authors</span>
          <div className="agent-bar-list">
            {topAuthors.slice(0, 8).map((entry, idx) => {
              const author = asRecord(entry);
              const handle = typeof author?.handle === "string" ? author.handle : "";
              const name = typeof author?.name === "string" ? author.name : handle;
              const count = typeof author?.count === "number" ? author.count : 0;
              const max = Math.max(
                1,
                typeof asRecord(topAuthors[0])?.count === "number"
                  ? (asRecord(topAuthors[0])?.count as number)
                  : 1,
              );
              return (
                <div key={handle || idx} className="agent-bar-row">
                  <span className="agent-bar-label">
                    {name} <span className="author-handle">@{handle}</span>
                  </span>
                  <div className="agent-bar-track">
                    <div
                      className="agent-bar-fill"
                      style={{ width: `${Math.max(4, Math.round((count / max) * 100))}%` }}
                    />
                  </div>
                  <span className="agent-bar-count">{count}</span>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function FormattedDomains({
  data,
  drilldown,
}: {
  data: Record<string, unknown>;
  drilldown: PostDrilldown;
}) {
  const domains = Array.isArray(data.domains) ? data.domains : [];
  const max = Math.max(
    1,
    typeof asRecord(domains[0])?.count === "number" ? (asRecord(domains[0])?.count as number) : 1,
  );
  return (
    <div className="agent-bar-list">
      {domains.map((entry, idx) => {
        const row = asRecord(entry);
        const domain = typeof row?.domain === "string" ? row.domain : "";
        const count = typeof row?.count === "number" ? row.count : 0;
        const authors = Array.isArray(row?.sampleAuthors)
          ? row.sampleAuthors.filter((a): a is string => typeof a === "string").join(", ")
          : "";
        return (
          <button
            key={domain || idx}
            type="button"
            className="agent-bar-row is-clickable"
            title={`Search posts linking to ${domain}`}
            onClick={() => drilldown.onSearchDomain(domain)}
          >
            <span className="agent-bar-label">
              <code>{domain}</code>
              {authors ? <span className="agent-meta-text"> · {authors}</span> : null}
            </span>
            <div className="agent-bar-track">
              <div
                className="agent-bar-fill"
                style={{ width: `${Math.max(4, Math.round((count / max) * 100))}%` }}
              />
            </div>
            <span className="agent-bar-count">{count}</span>
          </button>
        );
      })}
    </div>
  );
}

function FormattedCategories({
  data,
  drilldown,
}: {
  data: Record<string, unknown>;
  drilldown: PostDrilldown;
}) {
  const groups = asRecord(data.groups);
  if (!groups) return null;
  const labels: Record<string, string> = {
    apps: "Apps & projects",
    pinned: "Go-to",
    basics: "Basics",
    topics: "Topics",
  };
  return (
    <div className="agent-formatted">
      {(["apps", "pinned", "basics", "topics"] as const).map((groupKey) => {
        const list = Array.isArray(groups[groupKey]) ? groups[groupKey] : [];
        if (list.length === 0) return null;
        return (
          <div key={groupKey} className="agent-res-section">
            <span className="field-label">{labels[groupKey]}</span>
            <div className="agent-res-chips">
              {list.map((entry, idx) => {
                const cat = asRecord(entry);
                const id = typeof cat?.id === "string" ? cat.id : String(idx);
                const name = typeof cat?.name === "string" ? cat.name : id;
                const count = typeof cat?.count === "number" ? cat.count : 0;
                const color = typeof cat?.color === "string" ? cat.color : "violet";
                return (
                  <button
                    key={id}
                    type="button"
                    className="agent-res-chip"
                    onClick={() => drilldown.onSearchCategory(id)}
                  >
                    <span className="cat-dot" data-color={color} />
                    <span>{name}</span>
                    <span className="agent-res-chip-count">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function FormattedStorage({
  data,
  drilldown,
}: {
  data: Record<string, unknown>;
  drilldown: PostDrilldown;
}) {
  const storage = asRecord(data.storage);
  const breakdown = asRecord(storage?.breakdown);
  const largest = Array.isArray(storage?.largestPosts) ? storage.largestPosts : [];
  if (!storage) return null;

  const totalBytes = Number(storage.totalEstimatedBytes ?? 0);
  const avgBytes = Number(storage.avgPostBytes ?? 0);

  return (
    <div className="agent-formatted">
      <div className="agent-kpi-grid">
        <div className="agent-kpi-card">
          <span className="agent-kpi-label">Total estimate</span>
          <strong className="agent-kpi-value">{formatBytes(totalBytes)}</strong>
        </div>
        <div className="agent-kpi-card">
          <span className="agent-kpi-label">Avg per post</span>
          <strong className="agent-kpi-value">{formatBytes(avgBytes)}</strong>
        </div>
        <div className="agent-kpi-card">
          <span className="agent-kpi-label">Post text</span>
          <strong className="agent-kpi-value">
            {formatBytes(Number(breakdown?.textAndMetaBytes ?? 0))}
          </strong>
        </div>
        <div className="agent-kpi-card">
          <span className="agent-kpi-label">Quoted posts</span>
          <strong className="agent-kpi-value">
            {formatBytes(Number(breakdown?.quotedBytes ?? 0))}
          </strong>
        </div>
      </div>

      {largest.length > 0 ? (
        <div className="agent-res-section">
          <span className="field-label">Largest bookmarks</span>
          <div className="agent-bar-list">
            {largest.map((entry, idx) => {
              const row = asRecord(entry);
              const id = typeof row?.id === "string" ? row.id : String(idx);
              const handle = typeof row?.handle === "string" ? row.handle : "";
              const bytes = typeof row?.bytes === "number" ? row.bytes : 0;
              const preview = typeof row?.textPreview === "string" ? row.textPreview : "";
              return (
                <button
                  key={id}
                  type="button"
                  className="agent-bar-row is-clickable"
                  onClick={() => drilldown.onInspectPost(id)}
                >
                  <span className="agent-bar-label">
                    <strong>@{handle}</strong> · {preview}
                  </span>
                  <span className="agent-bar-count">{formatBytes(bytes)}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function canRenderFormatted(tool: AgentToolName, result: unknown): boolean {
  const data = asRecord(result);
  if (!data) return false;
  switch (tool) {
    case "memento_stats":
    case "memento_list_domains":
    case "memento_list_categories":
    case "memento_storage_analytics":
    case "memento_get_post":
      return true;
    case "memento_search_posts":
      return Array.isArray(data.posts);
    case "memento_find_similar":
      return Array.isArray(data.results);
    case "memento_export_digest":
      return Array.isArray(data.posts);
  }
}

export default function AgentOutput({
  tool,
  output,
  rawResult,
  outputError,
  summary,
  durationMs,
  drilldown,
}: {
  tool: AgentToolName;
  output: string;
  rawResult: unknown;
  outputError: boolean;
  summary: string | null;
  durationMs: number | null;
  drilldown: PostDrilldown;
}) {
  const markdown = !outputError ? extractResultMarkdown(rawResult) : null;
  const hasFormatted = !outputError && canRenderFormatted(tool, rawResult);
  const [preferredMode, setPreferredMode] = useState<ViewMode>("formatted");

  let activeMode: ViewMode = preferredMode;
  if (activeMode === "markdown" && !markdown) activeMode = hasFormatted ? "formatted" : "json";
  if (activeMode === "formatted" && !hasFormatted) activeMode = markdown ? "markdown" : "json";
  if (outputError || !output) activeMode = "json";

  const copyText = activeMode === "markdown" && markdown ? markdown : output;
  const outputBytes = output ? new TextEncoder().encode(copyText).byteLength : 0;

  const renderBody = () => {
    if (!output) {
      return (
        <pre className="agent-output">Run a tool or pick a quick preset above to inspect data.</pre>
      );
    }
    if (outputError) {
      return <pre className="agent-output is-error">{output}</pre>;
    }
    if (activeMode === "markdown" && markdown) {
      return <pre className="agent-output agent-output-md">{markdown}</pre>;
    }
    if (activeMode === "formatted" && hasFormatted) {
      const data = asRecord(rawResult)!;
      if (tool === "memento_stats") return <FormattedStats data={data} drilldown={drilldown} />;
      if (tool === "memento_list_domains") {
        return <FormattedDomains data={data} drilldown={drilldown} />;
      }
      if (tool === "memento_list_categories") {
        return <FormattedCategories data={data} drilldown={drilldown} />;
      }
      if (tool === "memento_storage_analytics") {
        return <FormattedStorage data={data} drilldown={drilldown} />;
      }
      if (tool === "memento_get_post") {
        return <PostResultCard post={data} drilldown={drilldown} />;
      }
      if (tool === "memento_find_similar") {
        const results = Array.isArray(data.results) ? data.results : [];
        if (results.length === 0) {
          return <p className="agent-empty-params">No related bookmarks found.</p>;
        }
        return (
          <div className="agent-res-list">
            {results.map((entry, idx) => {
              const row = asRecord(entry);
              const post = asRecord(row?.post);
              if (!post) return null;
              const score = typeof row?.score === "number" ? row.score : undefined;
              const reasons = Array.isArray(row?.reasons)
                ? row.reasons.filter((r): r is string => typeof r === "string")
                : undefined;
              return (
                <PostResultCard
                  key={typeof post.id === "string" ? post.id : idx}
                  post={post}
                  score={score}
                  reasons={reasons}
                  drilldown={drilldown}
                />
              );
            })}
          </div>
        );
      }
      const posts = Array.isArray(data.posts) ? data.posts : [];
      if (posts.length === 0) {
        return <p className="agent-empty-params">No matching bookmarks.</p>;
      }
      return (
        <div className="agent-res-list">
          {posts.map((entry, idx) => {
            const post = asRecord(entry);
            if (!post) return null;
            return (
              <PostResultCard
                key={typeof post.id === "string" ? post.id : idx}
                post={post}
                drilldown={drilldown}
              />
            );
          })}
        </div>
      );
    }
    return <pre className="agent-output">{output}</pre>;
  };

  return (
    <section className="agent-panel agent-output-panel">
      <div className="agent-output-head">
        <div className="agent-output-meta">
          <strong>Result</strong>
          {summary ? <span className="agent-meta-pill">{summary}</span> : null}
          {durationMs !== null ? (
            <span className="agent-meta-text">{formatDurationMs(durationMs)}</span>
          ) : null}
          {output ? <span className="agent-meta-text">{formatBytes(outputBytes)}</span> : null}
        </div>

        <div className="agent-output-controls">
          {!outputError && output ? (
            <div className="agent-segmented" role="tablist" aria-label="Output view">
              {hasFormatted ? (
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeMode === "formatted"}
                  className={`agent-seg-btn ${activeMode === "formatted" ? "is-active" : ""}`}
                  onClick={() => setPreferredMode("formatted")}
                >
                  Formatted
                </button>
              ) : null}
              {markdown ? (
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeMode === "markdown"}
                  className={`agent-seg-btn ${activeMode === "markdown" ? "is-active" : ""}`}
                  onClick={() => setPreferredMode("markdown")}
                >
                  Markdown
                </button>
              ) : null}
              <button
                type="button"
                role="tab"
                aria-selected={activeMode === "json"}
                className={`agent-seg-btn ${activeMode === "json" ? "is-active" : ""}`}
                onClick={() => setPreferredMode("json")}
              >
                JSON
              </button>
            </div>
          ) : null}
          {output ? (
            <>
              <CopyButton
                value={copyText}
                label={activeMode === "markdown" ? "Copy MD" : "Copy"}
                className="btn btn-sm"
              />
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  const isMd = activeMode === "markdown" && Boolean(markdown);
                  downloadFile(
                    suggestDownloadFilename(tool, isMd),
                    `${copyText}\n`,
                    isMd ? "text/markdown" : "application/json",
                  );
                }}
              >
                <Icon name="download" size={13} /> Save
              </button>
            </>
          ) : null}
        </div>
      </div>

      {renderBody()}
    </section>
  );
}
