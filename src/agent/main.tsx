import { useCallback, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { browser } from "wxt/browser";

import AgentOutput from "@/components/AgentOutput";
import AgentParamForm from "@/components/AgentParamForm";
import AgentSetupPanel from "@/components/AgentSetupPanel";
import AgentToolRail from "@/components/AgentToolRail";
import BrandMark from "@/components/BrandMark";
import Icon from "@/components/Icon";
import type { AgentBridgeStatus } from "@/lib/agent-bridge";
import {
  buildToolArgs,
  countResultSummary,
  emptyFormValues,
  formatArgsJson,
  formatDurationMs,
  type FormValues,
  formValuesFromArgs,
  getToolDefinition,
  getToolFields,
  pushRunHistory,
  type RunHistoryEntry,
  TOOL_PRESETS,
  TOOL_SHORT_LABELS,
  type ToolPreset,
} from "@/lib/agent-console";
import {
  AGENT_TOOLS,
  type AgentToolContext,
  type AgentToolName,
  buildArchiveSnapshot,
  executeAgentTool,
} from "@/lib/agent-tools";
import { archiveAll } from "@/lib/archive-client";
import {
  loadCategories,
  loadSettings,
  loadSyncMeta,
  onSettingsChanged,
  saveSettings,
} from "@/lib/storage";
import type { Category } from "@/lib/types";

import "@/styles/fonts.css";
import "@/styles/app.css";

interface ModelContextLike {
  registerTool(
    tool: {
      name: string;
      title?: string;
      description: string;
      inputSchema: Record<string, unknown>;
      annotations?: Record<string, unknown>;
      execute: (input: unknown) => Promise<unknown>;
    },
    options?: { signal?: AbortSignal },
  ): unknown;
}

function getModelContext(): ModelContextLike | null {
  const doc = document as Document & { modelContext?: ModelContextLike };
  const nav = navigator as Navigator & { modelContext?: ModelContextLike };
  return doc.modelContext ?? nav.modelContext ?? null;
}

function createConsoleToolContext(): AgentToolContext {
  return {
    async getState() {
      const [posts, categories, syncMeta] = await Promise.all([
        archiveAll(),
        loadCategories(),
        loadSyncMeta(),
      ]);
      return { posts, categories, syncMeta };
    },
  };
}

function AgentConsole() {
  const [selectedTool, setSelectedTool] = useState<AgentToolName>("memento_stats");
  const [inputMode, setInputMode] = useState<"form" | "json">("form");
  const [formValues, setFormValues] = useState<FormValues>(() => emptyFormValues("memento_stats"));
  const [argsText, setArgsText] = useState("{}");
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [output, setOutput] = useState<string>("");
  const [outputTool, setOutputTool] = useState<AgentToolName>("memento_stats");
  const [rawResult, setRawResult] = useState<unknown>(null);
  const [outputError, setOutputError] = useState(false);
  const [lastDurationMs, setLastDurationMs] = useState<number | null>(null);
  const [lastSummary, setLastSummary] = useState<string | null>(null);
  const [history, setHistory] = useState<RunHistoryEntry[]>([]);
  const [running, setRunning] = useState(false);
  const [showSetup, setShowSetup] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [webMcpState, setWebMcpState] = useState<"checking" | "registered" | "unsupported">(
    "checking",
  );
  const [summary, setSummary] = useState<{
    posts: number;
    categories: number;
    extId: string;
  } | null>(null);
  const [agentAccess, setAgentAccess] = useState<boolean>(false);
  const [bridgeStatus, setBridgeStatus] = useState<AgentBridgeStatus | null>(null);
  const autoRanRef = useRef(false);
  const historySeqRef = useRef(0);

  const runTool = useCallback(async (tool: AgentToolName, args: Record<string, unknown>) => {
    setRunning(true);
    setOutputError(false);
    setJsonError(null);
    const started = performance.now();
    try {
      const res = await executeAgentTool(tool, args, createConsoleToolContext());
      const durationMs = performance.now() - started;
      setOutputTool(tool);
      setLastDurationMs(durationMs);
      if (!res.ok) {
        setOutputError(true);
        setRawResult(null);
        setLastSummary(null);
        setOutput(res.error);
        historySeqRef.current += 1;
        setHistory((prev) =>
          pushRunHistory(prev, {
            id: historySeqRef.current,
            tool,
            args,
            ok: false,
            durationMs,
            timestamp: Date.now(),
            summary: null,
            output: res.error,
            rawResult: null,
          }),
        );
      } else {
        const nextSummary = countResultSummary(tool, res.result);
        const formatted = JSON.stringify(res.result, null, 2);
        setRawResult(res.result);
        setLastSummary(nextSummary);
        setOutput(formatted);
        historySeqRef.current += 1;
        setHistory((prev) =>
          pushRunHistory(prev, {
            id: historySeqRef.current,
            tool,
            args,
            ok: true,
            durationMs,
            timestamp: Date.now(),
            summary: nextSummary,
            output: formatted,
            rawResult: res.result,
          }),
        );
      }
    } catch (error) {
      const durationMs = performance.now() - started;
      const message = error instanceof Error ? error.message : "Failed to run tool";
      setOutputTool(tool);
      setLastDurationMs(durationMs);
      setOutputError(true);
      setRawResult(null);
      setLastSummary(null);
      setOutput(message);
    } finally {
      setRunning(false);
    }
  }, []);

  const refreshMeta = useCallback(() => {
    void createConsoleToolContext()
      .getState()
      .then((state) => {
        setCategories(state.categories);
        setSummary({
          posts: state.posts.length,
          categories: state.categories.length,
          extId: typeof chrome !== "undefined" ? (chrome.runtime?.id ?? "") : "",
        });
      })
      .catch(() => {
        // Keep prior summary.
      });
  }, []);

  const toolContextRef = useCallback(
    (node: HTMLDivElement | null) => {
      if (!node) return;
      let alive = true;
      const ctx = createConsoleToolContext();
      const abort = new AbortController();

      const refreshBridge = () => {
        void browser.runtime
          .sendMessage({ type: "agent:status" })
          .then((res: unknown) => {
            if (!alive || typeof res !== "object" || res === null) return;
            const data = res as Record<string, unknown>;
            if (data.ok === true) {
              setBridgeStatus({
                enabled: data.enabled === true,
                connected: data.connected === true,
                lastError: typeof data.lastError === "string" ? data.lastError : null,
                hostName: typeof data.hostName === "string" ? data.hostName : "com.memento.archive",
              });
            }
          })
          .catch(() => {
            // Ignore when worker is restarting.
          });
      };

      void ctx
        .getState()
        .then((state) => {
          if (!alive) return;
          setCategories(state.categories);
          setSummary({
            posts: state.posts.length,
            categories: state.categories.length,
            extId: typeof chrome !== "undefined" ? (chrome.runtime?.id ?? "") : "",
          });
        })
        .catch(() => {});

      refreshBridge();
      void loadSettings()
        .then((settings) => {
          if (alive) setAgentAccess(settings.agentAccess);
        })
        .catch(() => {});

      const stopSettings = onSettingsChanged((settings) => {
        if (!alive) return;
        setAgentAccess(settings.agentAccess);
        setTimeout(refreshBridge, 150);
      });

      const modelContext = getModelContext();
      if (!modelContext) {
        setWebMcpState("unsupported");
      } else {
        let ok = true;
        for (const tool of AGENT_TOOLS) {
          try {
            void modelContext.registerTool(
              {
                name: tool.name,
                title: tool.title,
                description: tool.description,
                inputSchema: tool.inputSchema,
                annotations: tool.annotations,
                execute: async (input) => {
                  const res = await executeAgentTool(tool.name, input, ctx);
                  if (!res.ok) throw new Error(res.error);
                  return res.result;
                },
              },
              { signal: abort.signal },
            );
          } catch {
            ok = false;
          }
        }
        setWebMcpState(ok ? "registered" : "unsupported");
      }

      if (!autoRanRef.current) {
        autoRanRef.current = true;
        void runTool("memento_stats", {});
      }

      return () => {
        alive = false;
        abort.abort();
        stopSettings();
      };
    },
    [runTool],
  );

  const currentTool = useMemo(() => getToolDefinition(selectedTool), [selectedTool]);
  const currentFields = useMemo(() => getToolFields(selectedTool), [selectedTool]);

  const selectTool = (tool: AgentToolName) => {
    setSelectedTool(tool);
    setFormValues(emptyFormValues(tool));
    setArgsText("{}");
    setJsonError(null);
  };

  const handleFieldChange = (key: string, value: string | boolean) => {
    setFormValues((prev) => {
      const next = { ...prev, [key]: value };
      setArgsText(formatArgsJson(buildToolArgs(selectedTool, next)));
      setJsonError(null);
      return next;
    });
  };

  const switchMode = (next: "form" | "json") => {
    if (next === inputMode) return;
    if (next === "json") {
      setArgsText(formatArgsJson(buildToolArgs(selectedTool, formValues)));
      setJsonError(null);
      setInputMode("json");
      return;
    }
    try {
      const parsed: unknown = argsText.trim() ? JSON.parse(argsText) : {};
      setFormValues(formValuesFromArgs(selectedTool, parsed));
      setJsonError(null);
      setInputMode("form");
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : "Invalid JSON");
    }
  };

  const runCurrent = () => {
    if (inputMode === "form") {
      const built = buildToolArgs(selectedTool, formValues);
      setArgsText(formatArgsJson(built));
      void runTool(selectedTool, built);
      return;
    }
    try {
      const parsed: unknown = argsText.trim() ? JSON.parse(argsText) : {};
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        setJsonError("Arguments must be a JSON object.");
        return;
      }
      void runTool(selectedTool, parsed as Record<string, unknown>);
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : "Invalid JSON");
    }
  };

  const runWithArgs = (tool: AgentToolName, args: Record<string, unknown>) => {
    setSelectedTool(tool);
    setFormValues(formValuesFromArgs(tool, args));
    setArgsText(formatArgsJson(args));
    setJsonError(null);
    void runTool(tool, args);
  };

  const applyPreset = (preset: ToolPreset) => {
    runWithArgs(preset.tool, preset.args);
  };

  const restoreHistory = (entry: RunHistoryEntry) => {
    setSelectedTool(entry.tool);
    setFormValues(formValuesFromArgs(entry.tool, entry.args));
    setArgsText(formatArgsJson(entry.args));
    setJsonError(null);
    setOutputTool(entry.tool);
    setOutputError(!entry.ok);
    setRawResult(entry.rawResult);
    setLastSummary(entry.summary);
    setLastDurationMs(entry.durationMs);
    setOutput(entry.output);
  };

  const drilldown = {
    onInspectPost: (id: string) => runWithArgs("memento_get_post", { id }),
    onFindSimilar: (id: string) => runWithArgs("memento_find_similar", { postId: id, limit: 10 }),
    onSearchCategory: (categoryId: string) =>
      runWithArgs("memento_search_posts", { category: categoryId, limit: 20 }),
    onSearchDomain: (domain: string) => runWithArgs("memento_search_posts", { domain, limit: 20 }),
  };

  const exportSnapshot = async () => {
    try {
      const state = await createConsoleToolContext().getState();
      const snapshot = buildArchiveSnapshot(state.posts, state.categories, state.syncMeta);
      const blob = new Blob([`${JSON.stringify(snapshot, null, 2)}\n`], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `memento-archive-${new Date().toISOString().slice(0, 10)}.json`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setOutputError(true);
      setOutput(error instanceof Error ? error.message : "Export failed");
    }
  };

  const toggleBridge = async (next: boolean) => {
    setAgentAccess(next);
    try {
      const current = await loadSettings();
      await saveSettings({ ...current, agentAccess: next });
    } catch {
      setAgentAccess(!next);
    }
  };

  return (
    <div ref={toolContextRef} className="memento-root agent-console">
      <div className="agent-console-inner">
        <header className="agent-console-head">
          <div className="brand">
            <BrandMark size={30} />
            <div>
              <h1>Agent Console</h1>
              <p>
                {summary
                  ? `${summary.posts} posts · ${summary.categories} categories · read-only local archive`
                  : "Loading local archive…"}
              </p>
            </div>
          </div>
          <div className="agent-console-actions">
            <button
              type="button"
              className={`btn agent-status-pill ${bridgeStatus?.connected ? "is-connected" : ""}`}
              onClick={() => setShowSetup((open) => !open)}
              aria-expanded={showSetup}
            >
              <span
                className={`agent-status-dot ${bridgeStatus?.connected ? "is-on" : ""}`}
                aria-hidden="true"
              />
              {bridgeStatus?.connected
                ? "MCP connected"
                : agentAccess
                  ? "Waiting for host"
                  : "Connect agent"}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              title="Refresh archive counts"
              onClick={refreshMeta}
            >
              <Icon name="refresh" size={14} />
            </button>
            <button type="button" className="btn" onClick={() => void exportSnapshot()}>
              <Icon name="download" size={14} /> Snapshot
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() =>
                window.open("https://x.com/i/history", "_blank", "noopener,noreferrer")
              }
            >
              Open Bookmarks
            </button>
          </div>
        </header>

        {showSetup ? (
          <AgentSetupPanel
            extId={summary?.extId ?? "<extension-id>"}
            webMcpState={webMcpState}
            agentAccess={agentAccess}
            bridgeStatus={bridgeStatus}
            onToggleBridge={(next) => void toggleBridge(next)}
          />
        ) : null}

        <div className="agent-presets" role="group" aria-label="Quick presets">
          <span className="agent-presets-label">Quick run</span>
          {TOOL_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="agent-preset-chip"
              title={preset.description}
              onClick={() => applyPreset(preset)}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="agent-workbench">
          <AgentToolRail selectedTool={selectedTool} onSelect={selectTool} />

          <main className="agent-main">
            <section className="agent-panel">
              <div className="agent-panel-head">
                <div>
                  <div className="agent-panel-title-row">
                    <h2>{TOOL_SHORT_LABELS[selectedTool]}</h2>
                    <code className="agent-panel-code">{currentTool.name}</code>
                  </div>
                  <p className="field-hint">{currentTool.description}</p>
                </div>
                <div className="agent-segmented" role="tablist" aria-label="Input mode">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={inputMode === "form"}
                    className={`agent-seg-btn ${inputMode === "form" ? "is-active" : ""}`}
                    onClick={() => switchMode("form")}
                  >
                    Form
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={inputMode === "json"}
                    className={`agent-seg-btn ${inputMode === "json" ? "is-active" : ""}`}
                    onClick={() => switchMode("json")}
                  >
                    JSON
                  </button>
                </div>
              </div>

              <AgentParamForm
                fields={currentFields}
                values={formValues}
                categories={categories}
                mode={inputMode}
                argsText={argsText}
                jsonError={jsonError}
                onChangeField={handleFieldChange}
                onChangeArgsText={(next) => {
                  setArgsText(next);
                  setJsonError(null);
                }}
                onSubmit={runCurrent}
              />

              <div className="agent-runner-bar">
                <div className="agent-runner-buttons">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={running}
                    onClick={runCurrent}
                  >
                    <Icon name={running ? "loading" : "play"} size={14} />
                    {running ? "Running…" : "Run tool"}
                  </button>
                  {currentFields.length > 0 ? (
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => {
                        setFormValues(emptyFormValues(selectedTool));
                        setArgsText("{}");
                        setJsonError(null);
                      }}
                    >
                      Reset
                    </button>
                  ) : null}
                </div>
                <span className="agent-shortcut-tip">
                  <kbd>⌘</kbd>
                  <kbd>↵</kbd> run
                </span>
              </div>
            </section>

            <AgentOutput
              tool={outputTool}
              output={output}
              rawResult={rawResult}
              outputError={outputError}
              summary={lastSummary}
              durationMs={lastDurationMs}
              drilldown={drilldown}
            />

            {history.length > 0 ? (
              <section className="agent-panel agent-history-panel" aria-label="Recent runs">
                <div className="agent-output-head">
                  <strong>Recent runs</strong>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setHistory([])}
                  >
                    Clear
                  </button>
                </div>
                <div className="agent-history-list">
                  {history.map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      className={`agent-history-item ${entry.ok ? "" : "is-error"}`}
                      onClick={() => restoreHistory(entry)}
                    >
                      <span className="agent-history-tool">{TOOL_SHORT_LABELS[entry.tool]}</span>
                      {entry.summary ? (
                        <span className="agent-meta-pill">{entry.summary}</span>
                      ) : null}
                      <span className="agent-meta-text">{formatDurationMs(entry.durationMs)}</span>
                      <code className="agent-history-args">
                        {Object.keys(entry.args).length > 0 ? JSON.stringify(entry.args) : "{}"}
                      </code>
                    </button>
                  ))}
                </div>
              </section>
            ) : null}
          </main>
        </div>
      </div>
    </div>
  );
}

const container = document.getElementById("root");
if (container) createRoot(container).render(<AgentConsole />);
