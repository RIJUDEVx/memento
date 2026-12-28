import { AGENT_TOOLS, type AgentToolDefinition, type AgentToolName } from "./agent-tools";

export type ToolGroupId = "overview" | "search" | "export";

export interface ToolGroup {
  id: ToolGroupId;
  label: string;
  tools: AgentToolName[];
}

export const TOOL_GROUPS: readonly ToolGroup[] = [
  {
    id: "overview",
    label: "Overview",
    tools: [
      "memento_stats",
      "memento_storage_analytics",
      "memento_list_categories",
      "memento_list_domains",
    ],
  },
  {
    id: "search",
    label: "Search & lookup",
    tools: ["memento_search_posts", "memento_get_post", "memento_find_similar"],
  },
  {
    id: "export",
    label: "Export",
    tools: ["memento_export_digest"],
  },
];

export const TOOL_SHORT_LABELS: Record<AgentToolName, string> = {
  memento_stats: "Stats",
  memento_storage_analytics: "Storage",
  memento_list_categories: "Categories",
  memento_list_domains: "Domains",
  memento_search_posts: "Search posts",
  memento_get_post: "Get post",
  memento_find_similar: "Find similar",
  memento_export_digest: "Export digest",
};

export interface ToolPreset {
  id: string;
  label: string;
  description: string;
  tool: AgentToolName;
  args: Record<string, unknown>;
}

export const TOOL_PRESETS: readonly ToolPreset[] = [
  {
    id: "stats-overview",
    label: "Archive overview",
    description: "Totals, top authors, media breakdown, and category counts",
    tool: "memento_stats",
    args: {},
  },
  {
    id: "search-ui",
    label: "Search “UI”",
    description: "Whole-word UI matches ranked by relevance",
    tool: "memento_search_posts",
    args: { search: "UI", sort: "relevance", limit: 20 },
  },
  {
    id: "search-uncategorized",
    label: "Uncategorized",
    description: "Bookmarks that do not belong to any category yet",
    tool: "memento_search_posts",
    args: { category: "uncategorized", sort: "newest", limit: 20 },
  },
  {
    id: "search-removed",
    label: "Removed posts",
    description: "Bookmarks no longer present on X",
    tool: "memento_search_posts",
    args: { removedOnly: true, limit: 20 },
  },
  {
    id: "top-domains",
    label: "Top domains",
    description: "Most frequently linked domains across your archive",
    tool: "memento_list_domains",
    args: { limit: 25 },
  },
  {
    id: "storage-usage",
    label: "Storage usage",
    description: "Estimated footprint by component and largest bookmarks",
    tool: "memento_storage_analytics",
    args: {},
  },
  {
    id: "export-md",
    label: "Markdown digest",
    description: "Recent 25 bookmarks grouped by category",
    tool: "memento_export_digest",
    args: { format: "markdown", groupBy: "category", limit: 25 },
  },
];

export type FieldKind = "text" | "number" | "select" | "category" | "boolean" | "date";

export interface FieldOption {
  value: string;
  label: string;
}

export interface ToolFieldSpec {
  key: string;
  label: string;
  kind: FieldKind;
  placeholder?: string;
  hint?: string;
  options?: readonly FieldOption[];
  min?: number;
  max?: number;
  defaultValue?: string | number | boolean;
  required?: boolean;
  half?: boolean;
}

const MEDIA_FIELD_OPTIONS: readonly FieldOption[] = [
  { value: "", label: "Any media" },
  { value: "media", label: "Has media" },
  { value: "video", label: "Video or GIF" },
  { value: "image", label: "Photo" },
  { value: "links", label: "Has links" },
  { value: "none", label: "Text only" },
];

const SORT_FIELD_OPTIONS: readonly FieldOption[] = [
  { value: "", label: "Newest first (default)" },
  { value: "relevance", label: "Best match (relevance)" },
  { value: "oldest", label: "Oldest first" },
  { value: "saved", label: "Recently archived" },
  { value: "popular", label: "Most liked" },
];

const SEARCH_FIELDS: readonly ToolFieldSpec[] = [
  {
    key: "search",
    label: "Search query",
    kind: "text",
    placeholder: 'e.g. UI -has:video, "design system", from:ada, domain:github.com',
  },
  {
    key: "category",
    label: "Category",
    kind: "category",
    half: true,
  },
  {
    key: "sort",
    label: "Sort",
    kind: "select",
    options: SORT_FIELD_OPTIONS,
    half: true,
  },
  {
    key: "author",
    label: "Author handle",
    kind: "text",
    placeholder: "@handle",
    half: true,
  },
  {
    key: "domain",
    label: "Domain",
    kind: "text",
    placeholder: "github.com",
    half: true,
  },
  {
    key: "media",
    label: "Media filter",
    kind: "select",
    options: MEDIA_FIELD_OPTIONS,
    half: true,
  },
  {
    key: "removedOnly",
    label: "Only removed from Bookmarks",
    kind: "boolean",
    half: true,
  },
  {
    key: "after",
    label: "Created after",
    kind: "date",
    half: true,
  },
  {
    key: "before",
    label: "Created before",
    kind: "date",
    half: true,
  },
];

const TOOL_FIELDS: Record<AgentToolName, readonly ToolFieldSpec[]> = {
  memento_stats: [],
  memento_storage_analytics: [],
  memento_list_categories: [],
  memento_list_domains: [
    { key: "category", label: "Category scope", kind: "category", half: true },
    {
      key: "limit",
      label: "Max domains",
      kind: "number",
      min: 1,
      max: 200,
      defaultValue: 30,
      half: true,
    },
  ],
  memento_search_posts: [
    ...SEARCH_FIELDS,
    {
      key: "format",
      label: "Output format",
      kind: "select",
      options: [
        { value: "", label: "Compact (default)" },
        { value: "full", label: "Full post objects" },
        { value: "markdown", label: "Markdown" },
      ],
      half: true,
    },
    {
      key: "limit",
      label: "Limit",
      kind: "number",
      min: 1,
      max: 100,
      defaultValue: 20,
      half: true,
    },
    {
      key: "offset",
      label: "Offset",
      kind: "number",
      min: 0,
      defaultValue: 0,
      half: true,
    },
  ],
  memento_get_post: [
    {
      key: "id",
      label: "Post ID (rest_id)",
      kind: "text",
      placeholder: "e.g. 2137060374960898112",
      hint: "Find a post ID via Search posts, or from the end of an X status URL.",
      required: true,
    },
  ],
  memento_find_similar: [
    {
      key: "postId",
      label: "Seed post ID",
      kind: "text",
      placeholder: "Optional archived post id",
      half: true,
    },
    {
      key: "limit",
      label: "Max results",
      kind: "number",
      min: 1,
      max: 50,
      defaultValue: 10,
      half: true,
    },
    {
      key: "text",
      label: "Or free-text query",
      kind: "text",
      placeholder: "e.g. local-first SQLite sync in Rust",
    },
    {
      key: "excludeSelf",
      label: "Exclude seed post itself",
      kind: "boolean",
      defaultValue: true,
    },
  ],
  memento_export_digest: [
    ...SEARCH_FIELDS,
    {
      key: "format",
      label: "Format",
      kind: "select",
      options: [
        { value: "", label: "Markdown (default)" },
        { value: "json", label: "JSON" },
      ],
      half: true,
    },
    {
      key: "groupBy",
      label: "Group by",
      kind: "select",
      options: [
        { value: "", label: "Flat list (default)" },
        { value: "category", label: "Category" },
        { value: "date", label: "Date" },
      ],
      half: true,
    },
    {
      key: "limit",
      label: "Limit",
      kind: "number",
      min: 1,
      max: 500,
      defaultValue: 50,
      half: true,
    },
  ],
};

export function getToolDefinition(name: AgentToolName): AgentToolDefinition {
  return AGENT_TOOLS.find((tool) => tool.name === name) ?? AGENT_TOOLS[0];
}

export function getToolFields(name: AgentToolName): readonly ToolFieldSpec[] {
  return TOOL_FIELDS[name];
}

export type FormValues = Record<string, string | boolean>;

export function emptyFormValues(name: AgentToolName): FormValues {
  const values: FormValues = {};
  for (const field of TOOL_FIELDS[name]) {
    if (field.kind === "boolean") {
      values[field.key] = field.defaultValue === true;
    } else if (field.defaultValue !== undefined) {
      values[field.key] = "";
    } else {
      values[field.key] = "";
    }
  }
  return values;
}

export function formValuesFromArgs(name: AgentToolName, args: unknown): FormValues {
  const values = emptyFormValues(name);
  if (typeof args !== "object" || args === null || Array.isArray(args)) return values;
  const record = args as Record<string, unknown>;
  for (const field of TOOL_FIELDS[name]) {
    const raw = record[field.key];
    if (raw === undefined || raw === null) continue;
    if (field.kind === "boolean") {
      values[field.key] = raw === true;
    } else if (field.kind === "date") {
      if (typeof raw === "string") {
        values[field.key] = raw.slice(0, 10);
      } else if (typeof raw === "number" && Number.isFinite(raw)) {
        values[field.key] = new Date(raw).toISOString().slice(0, 10);
      }
    } else if (typeof raw === "string" || typeof raw === "number") {
      values[field.key] = String(raw);
    }
  }
  return values;
}

export function buildToolArgs(name: AgentToolName, values: FormValues): Record<string, unknown> {
  const args: Record<string, unknown> = {};
  for (const field of TOOL_FIELDS[name]) {
    const value = values[field.key];
    if (field.kind === "boolean") {
      if (field.defaultValue === true) {
        if (value === false) args[field.key] = false;
      } else if (value === true) {
        args[field.key] = true;
      }
      continue;
    }
    const text = typeof value === "string" ? value.trim() : "";
    if (!text) continue;
    if (field.kind === "number") {
      const parsed = Number(text);
      if (Number.isFinite(parsed)) {
        const clamped = Math.trunc(parsed);
        args[field.key] = clamped;
      }
    } else {
      args[field.key] = text;
    }
  }
  return args;
}

export function formatArgsJson(args: Record<string, unknown>): string {
  return JSON.stringify(args, null, 2);
}

export function buildMcpInstallCommand(extId: string): string {
  return `bun run mcp:install -- --ext-id ${extId || "<extension-id>"}`;
}

export function buildMcpServerConfig(cwd = "/path/to/memento"): string {
  return JSON.stringify(
    {
      mcpServers: {
        memento: {
          command: "bun",
          args: ["mcp/memento-mcp.ts"],
          cwd,
        },
      },
    },
    null,
    2,
  );
}

export function buildOfflineCliCommand(): string {
  return "bun mcp/memento-mcp.ts --snapshot ~/Downloads/memento-archive.json";
}

export function formatDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "0 ms";
  if (ms < 1) return "<1 ms";
  if (ms < 100) return `${ms.toFixed(1)} ms`;
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

export function extractResultMarkdown(result: unknown): string | null {
  if (typeof result !== "object" || result === null || Array.isArray(result)) return null;
  const record = result as Record<string, unknown>;
  return typeof record.markdown === "string" ? record.markdown : null;
}

export function countResultSummary(tool: AgentToolName, result: unknown): string | null {
  if (typeof result !== "object" || result === null || Array.isArray(result)) return null;
  const r = result as Record<string, unknown>;
  switch (tool) {
    case "memento_search_posts": {
      const total = typeof r.total === "number" ? r.total : null;
      const posts = Array.isArray(r.posts) ? r.posts.length : null;
      if (total !== null && posts !== null) return `${posts} of ${total} posts`;
      if (total !== null) return `${total} matching posts`;
      return null;
    }
    case "memento_find_similar": {
      const count = typeof r.count === "number" ? r.count : null;
      return count !== null ? `${count} ${count === 1 ? "match" : "matches"}` : null;
    }
    case "memento_list_domains": {
      const domains = Array.isArray(r.domains) ? r.domains.length : null;
      const total = typeof r.totalDomains === "number" ? r.totalDomains : null;
      if (domains !== null && total !== null) return `${domains} of ${total} domains`;
      return null;
    }
    case "memento_list_categories": {
      const groups = r.groups as Record<string, unknown[]> | undefined;
      if (!groups || typeof groups !== "object") return null;
      let count = 0;
      for (const value of Object.values(groups)) {
        if (Array.isArray(value)) count += value.length;
      }
      return `${count} categories`;
    }
    case "memento_export_digest": {
      const exported = typeof r.exported === "number" ? r.exported : null;
      const total = typeof r.total === "number" ? r.total : null;
      if (exported !== null && total !== null) return `${exported} of ${total} exported`;
      return null;
    }
    case "memento_stats": {
      const total = typeof r.totalPosts === "number" ? r.totalPosts : null;
      return total !== null ? `${total} posts` : null;
    }
    default:
      return null;
  }
}

export function suggestDownloadFilename(
  tool: AgentToolName,
  asMarkdown: boolean,
  now = new Date(),
): string {
  const day = now.toISOString().slice(0, 10);
  const short = tool.replace(/^memento_/, "").replaceAll("_", "-");
  return `memento-${short}-${day}.${asMarkdown ? "md" : "json"}`;
}

export interface RunHistoryEntry {
  id: number;
  tool: AgentToolName;
  args: Record<string, unknown>;
  ok: boolean;
  durationMs: number;
  timestamp: number;
  summary: string | null;
  output: string;
  rawResult: unknown;
}

export function pushRunHistory(
  history: readonly RunHistoryEntry[],
  entry: RunHistoryEntry,
  max = 12,
): RunHistoryEntry[] {
  const next = [entry, ...history];
  return next.length > max ? next.slice(0, max) : next;
}

export function isSafeExternalUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}
