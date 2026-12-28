import { describe, expect, test } from "bun:test";

import {
  buildMcpInstallCommand,
  buildMcpServerConfig,
  buildOfflineCliCommand,
  buildToolArgs,
  countResultSummary,
  extractResultMarkdown,
  formatDurationMs,
  formValuesFromArgs,
  getToolFields,
  isSafeExternalUrl,
  pushRunHistory,
  suggestDownloadFilename,
  TOOL_GROUPS,
  TOOL_PRESETS,
} from "@/lib/agent-console";
import { AGENT_TOOLS } from "@/lib/agent-tools";

describe("agent console helpers", () => {
  test("groups every registered agent tool exactly once", () => {
    const grouped = TOOL_GROUPS.flatMap((group) => group.tools);
    expect(grouped.length).toBe(AGENT_TOOLS.length);
    expect(new Set(grouped)).toEqual(new Set(AGENT_TOOLS.map((tool) => tool.name)));
  });

  test("presets reference valid tools and fields round-trip cleanly", () => {
    const toolNames = new Set(AGENT_TOOLS.map((tool) => tool.name));
    for (const preset of TOOL_PRESETS) {
      expect(toolNames.has(preset.tool)).toBe(true);
      const values = formValuesFromArgs(preset.tool, preset.args);
      const rebuilt = buildToolArgs(preset.tool, values);
      expect(rebuilt).toEqual(preset.args);
    }
  });

  test("omits empty and default field values when building tool args", () => {
    expect(getToolFields("memento_stats")).toEqual([]);
    expect(
      buildToolArgs("memento_search_posts", {
        search: "  UI  ",
        category: "",
        sort: "relevance",
        removedOnly: true,
        limit: "15",
        offset: "",
      }),
    ).toEqual({
      search: "UI",
      sort: "relevance",
      removedOnly: true,
      limit: 15,
    });

    // excludeSelf defaults to true, so only explicit false is emitted.
    expect(buildToolArgs("memento_find_similar", { text: "rust", excludeSelf: true })).toEqual({
      text: "rust",
    });
    expect(buildToolArgs("memento_find_similar", { text: "rust", excludeSelf: false })).toEqual({
      text: "rust",
      excludeSelf: false,
    });
  });

  test("converts numeric timestamps back to YYYY-MM-DD in date fields", () => {
    const values = formValuesFromArgs("memento_search_posts", {
      after: Date.UTC(2026, 11, 10),
      before: "2026-12-20T12:00:00Z",
    });
    expect(values.after).toBe("2026-12-10");
    expect(values.before).toBe("2026-12-20");
  });

  test("formats MCP setup snippets, durations, summaries, and filenames", () => {
    expect(buildMcpInstallCommand("abc123")).toBe("bun run mcp:install -- --ext-id abc123");
    const parsed = JSON.parse(buildMcpServerConfig("/repo")) as {
      mcpServers: { memento: { cwd: string } };
    };
    expect(parsed.mcpServers.memento.cwd).toBe("/repo");
    expect(buildOfflineCliCommand()).toContain("--snapshot");

    expect(formatDurationMs(0.4)).toBe("<1 ms");
    expect(formatDurationMs(12.34)).toBe("12.3 ms");
    expect(formatDurationMs(350.8)).toBe("351 ms");
    expect(formatDurationMs(1420)).toBe("1.42 s");

    expect(countResultSummary("memento_search_posts", { total: 42, posts: [1, 2] })).toBe(
      "2 of 42 posts",
    );
    expect(countResultSummary("memento_find_similar", { count: 1 })).toBe("1 match");
    expect(countResultSummary("memento_list_domains", { totalDomains: 50, domains: [1] })).toBe(
      "1 of 50 domains",
    );
    expect(
      countResultSummary("memento_list_categories", { groups: { apps: [1], basics: [2, 3] } }),
    ).toBe("3 categories");
    expect(extractResultMarkdown({ markdown: "# Hi" })).toBe("# Hi");
    expect(extractResultMarkdown({ posts: [] })).toBeNull();

    const now = new Date("2026-12-28T00:00:00Z");
    expect(suggestDownloadFilename("memento_export_digest", true, now)).toBe(
      "memento-export-digest-2026-12-28.md",
    );
    expect(suggestDownloadFilename("memento_stats", false, now)).toBe(
      "memento-stats-2026-12-28.json",
    );
  });

  test("caps run history newest-first and guards external URLs", () => {
    let history = pushRunHistory([], {
      id: 1,
      tool: "memento_stats",
      args: {},
      ok: true,
      durationMs: 1,
      timestamp: 1,
      summary: null,
      output: "{}",
      rawResult: {},
    });
    history = pushRunHistory(
      history,
      {
        id: 2,
        tool: "memento_list_domains",
        args: {},
        ok: true,
        durationMs: 2,
        timestamp: 2,
        summary: null,
        output: "{}",
        rawResult: {},
      },
      1,
    );
    expect(history.map((item) => item.id)).toEqual([2]);

    expect(isSafeExternalUrl("https://x.com/ada/status/1")).toBe(true);
    expect(isSafeExternalUrl("http://github.com/org/repo")).toBe(true);
    expect(isSafeExternalUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeExternalUrl("not a url")).toBe(false);
  });
});
