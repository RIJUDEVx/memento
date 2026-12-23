import { useCallback, useState } from "react";
import { createRoot } from "react-dom/client";
import { browser } from "wxt/browser";

import BrandMark from "@/components/BrandMark";
import Icon from "@/components/Icon";
import type { AgentBridgeStatus } from "@/lib/agent-bridge";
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
  const [argsText, setArgsText] = useState("{}");
  const [output, setOutput] = useState<string>("");
  const [outputError, setOutputError] = useState(false);
  const [running, setRunning] = useState(false);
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

  const toolContextRef = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    let alive = true;
    const ctx = createConsoleToolContext();
    const abort = new AbortController();

    const refreshSummary = () => {
      void ctx
        .getState()
        .then((state) => {
          if (!alive) return;
          setSummary({
            posts: state.posts.length,
            categories: state.categories.length,
            extId: chrome.runtime?.id ?? "",
          });
        })
        .catch(() => {
          // Keep prior summary.
        });
    };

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

    refreshSummary();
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

    return () => {
      alive = false;
      abort.abort();
      stopSettings();
    };
  }, []);

  const runSelected = async () => {
    setRunning(true);
    setOutputError(false);
    try {
      const parsed: unknown = argsText.trim() ? JSON.parse(argsText) : {};
      const res = await executeAgentTool(selectedTool, parsed, createConsoleToolContext());
      if (!res.ok) {
        setOutputError(true);
        setOutput(res.error);
      } else {
        setOutput(JSON.stringify(res.result, null, 2));
      }
    } catch (error) {
      setOutputError(true);
      setOutput(error instanceof Error ? error.message : "Failed to run tool");
    } finally {
      setRunning(false);
    }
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

  const currentTool = AGENT_TOOLS.find((tool) => tool.name === selectedTool) ?? AGENT_TOOLS[0];

  return (
    <div ref={toolContextRef} className="memento-root agent-console">
      <div className="agent-console-inner">
        <header className="agent-console-head">
          <div className="brand">
            <BrandMark size={30} />
            <div>
              <h1>Memento Agent Console</h1>
              <p>
                {summary
                  ? `${summary.posts} posts · ${summary.categories} categories · read-only · extension-origin only`
                  : "Loading local archive…"}
              </p>
            </div>
          </div>
          <div className="agent-console-actions">
            <button type="button" className="btn" onClick={() => void exportSnapshot()}>
              <Icon name="download" size={14} /> Export snapshot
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

        <section className="agent-console-cards">
          <div className="agent-info-card">
            <strong>WebMCP (in-browser agents)</strong>
            <span className={`agent-status ${webMcpState === "registered" ? "is-connected" : ""}`}>
              {webMcpState === "registered"
                ? `${AGENT_TOOLS.length} tools registered on modelContext`
                : webMcpState === "checking"
                  ? "Checking browser support…"
                  : "Browser does not expose document.modelContext; use the console or MCP server below."}
            </span>
          </div>

          <label className="agent-toggle-card">
            <div>
              <strong>Native MCP bridge (CLI/desktop agents)</strong>
              <span className={`agent-status ${bridgeStatus?.connected ? "is-connected" : ""}`}>
                {bridgeStatus?.connected
                  ? "Connected"
                  : agentAccess
                    ? (bridgeStatus?.lastError ?? "Waiting for native host")
                    : "Off"}
              </span>
            </div>
            <input
              type="checkbox"
              checked={agentAccess}
              onChange={(event) => void toggleBridge(event.target.checked)}
              aria-label="Enable native MCP bridge"
            />
          </label>
        </section>

        <section className="agent-runner">
          <div className="agent-runner-controls">
            <label className="field">
              <span className="field-label">Tool</span>
              <select
                className="text-input"
                aria-label="Select agent tool"
                value={selectedTool}
                onChange={(event) => {
                  setSelectedTool(event.target.value as AgentToolName);
                  setArgsText("{}");
                }}
              >
                {AGENT_TOOLS.map((tool) => (
                  <option key={tool.name} value={tool.name}>
                    {tool.name} — {tool.title}
                  </option>
                ))}
              </select>
            </label>
            <p className="field-hint">{currentTool.description}</p>
            <label className="field">
              <span className="field-label">Arguments (JSON)</span>
              <textarea
                className="agent-textarea"
                rows={4}
                spellCheck={false}
                value={argsText}
                onChange={(event) => setArgsText(event.target.value)}
              />
            </label>
            <div className="agent-runner-buttons">
              <button
                type="button"
                className="btn btn-primary"
                disabled={running}
                onClick={() => void runSelected()}
              >
                {running ? "Running…" : "Run tool"}
              </button>
              {output ? (
                <button
                  type="button"
                  className="btn"
                  onClick={() => void navigator.clipboard?.writeText(output)}
                >
                  <Icon name="copy" size={14} /> Copy result
                </button>
              ) : null}
            </div>
          </div>

          <div className="agent-runner-output">
            <span className="field-label">Output</span>
            <pre className={`agent-output ${outputError ? "is-error" : ""}`}>
              {output || "Run a tool to inspect JSON output from your local archive."}
            </pre>
          </div>
        </section>
      </div>
    </div>
  );
}

const container = document.getElementById("root");
if (container) createRoot(container).render(<AgentConsole />);
