import { useCallback, useState } from "react";
import { browser } from "wxt/browser";

import { useController } from "@/components/AppContext";
import Icon from "@/components/Icon";
import type { AgentBridgeStatus } from "@/lib/agent-bridge";
import { AGENT_TOOLS } from "@/lib/agent-tools";
import { loadSettings, onSettingsChanged, saveSettings } from "@/lib/storage";
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogTitle,
} from "@/ui/Dialog";

interface AgentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onExportSnapshot: () => void;
}

function getExtensionId(): string {
  try {
    return typeof chrome !== "undefined" && chrome.runtime?.id
      ? chrome.runtime.id
      : "<extension-id>";
  } catch {
    return "<extension-id>";
  }
}

function hasExtensionRuntime(): boolean {
  try {
    return typeof chrome !== "undefined" && Boolean(chrome.runtime?.id);
  } catch {
    return false;
  }
}

export default function AgentDialog({ open, onOpenChange, onExportSnapshot }: AgentDialogProps) {
  const controller = useController();
  const [agentAccess, setAgentAccess] = useState<boolean | null>(null);
  const [status, setStatus] = useState<AgentBridgeStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isExtension = hasExtensionRuntime();
  const extId = getExtensionId();

  const installCommand = `bun run mcp:install -- --ext-id ${extId}`;
  const mcpConfig = JSON.stringify(
    {
      mcpServers: {
        memento: {
          command: "bun",
          args: ["mcp/memento-mcp.ts"],
          cwd: "/path/to/memento",
        },
      },
    },
    null,
    2,
  );

  const loadStateRef = useCallback(
    (node: HTMLDivElement | null) => {
      if (!node || !isExtension) return;
      let alive = true;
      const refreshStatus = () => {
        void browser.runtime
          .sendMessage({ type: "agent:status" })
          .then((res: unknown) => {
            if (!alive || typeof res !== "object" || res === null) return;
            const data = res as Record<string, unknown>;
            if (data.ok === true) {
              setStatus({
                enabled: data.enabled === true,
                connected: data.connected === true,
                lastError: typeof data.lastError === "string" ? data.lastError : null,
                hostName: typeof data.hostName === "string" ? data.hostName : "com.memento.archive",
              });
            }
          })
          .catch(() => {
            // Preview or inactive worker.
          });
      };

      void loadSettings()
        .then((settings) => {
          if (alive) setAgentAccess(settings.agentAccess);
        })
        .catch(() => {
          if (alive) setAgentAccess(false);
        });
      refreshStatus();
      const timer = setInterval(refreshStatus, 2500);
      const stop = onSettingsChanged((settings) => {
        if (!alive) return;
        setAgentAccess(settings.agentAccess);
        setTimeout(refreshStatus, 150);
      });
      return () => {
        alive = false;
        clearInterval(timer);
        stop();
      };
    },
    [isExtension],
  );

  const toggleAgentAccess = async (next: boolean) => {
    const previous = agentAccess;
    setAgentAccess(next);
    setError(null);
    try {
      const current = await loadSettings();
      await saveSettings({ ...current, agentAccess: next });
    } catch {
      setAgentAccess(previous);
      setError("Could not save agent access setting.");
    }
  };

  const openConsole = () => {
    if (!isExtension) return;
    const url = chrome.runtime.getURL("agent.html");
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const statusText = !isExtension
    ? "Preview mode — open inside the installed extension to enable live agent access."
    : status?.connected
      ? "Connected to local native host"
      : agentAccess
        ? (status?.lastError ?? "Waiting for native host (run install command below)")
        : "Off — no native host connection";

  return (
    <GlassDialog open={open} onOpenChange={onOpenChange}>
      <GlassDialogContent size="lg" placement="center">
        <div ref={loadStateRef} className="agent-dialog">
          <div className="dialog-head">
            <div>
              <GlassDialogTitle>Agent access &amp; MCP</GlassDialogTitle>
              <GlassDialogDescription>
                Let local AI agents browse, search, relate, and export your bookmarks read-only with
                zero network ports or cloud sync.
              </GlassDialogDescription>
            </div>
            <GlassDialogClose label="Close agent settings">
              <Icon name="cancel" size={16} />
            </GlassDialogClose>
          </div>

          <div className="dialog-body">
            <label className="agent-toggle-card">
              <div>
                <strong>Live native MCP bridge</strong>
                <span className={`agent-status ${status?.connected ? "is-connected" : ""}`}>
                  {statusText}
                </span>
              </div>
              <input
                type="checkbox"
                checked={agentAccess ?? false}
                disabled={!isExtension || agentAccess === null}
                onChange={(event) => void toggleAgentAccess(event.target.checked)}
                aria-label="Enable live native MCP bridge"
              />
            </label>

            {error ? (
              <p className="sync-warn" role="alert">
                {error}
              </p>
            ) : null}

            <div className="agent-section">
              <div className="agent-section-head">
                <span className="field-label">1. Install native host (live read-only)</span>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => void controller.copyLink(installCommand)}
                >
                  <Icon name="copy" size={13} /> Copy
                </button>
              </div>
              <pre className="agent-code">{installCommand}</pre>
            </div>

            <div className="agent-section">
              <div className="agent-section-head">
                <span className="field-label">2. Add MCP server to your agent</span>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => void controller.copyLink(mcpConfig)}
                >
                  <Icon name="copy" size={13} /> Copy
                </button>
              </div>
              <pre className="agent-code">{mcpConfig}</pre>
              <span className="field-hint">
                Or use offline read-only mode anytime by exporting a snapshot and running{" "}
                <code>bun mcp/memento-mcp.ts --snapshot ~/Downloads/memento-archive.json</code>.
              </span>
            </div>

            <div className="agent-section">
              <span className="field-label">Available read-only tools ({AGENT_TOOLS.length})</span>
              <div className="agent-tool-list">
                {AGENT_TOOLS.map((tool) => (
                  <div key={tool.name} className="agent-tool-row">
                    <code>{tool.name}</code>
                    <span className="agent-tool-badge is-read">read</span>
                    <span className="agent-tool-desc">{tool.title}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="dialog-foot">
            <button type="button" className="btn" onClick={onExportSnapshot}>
              <Icon name="download" size={14} /> Export snapshot
            </button>
            <div className="dialog-foot-right">
              {isExtension ? (
                <button type="button" className="btn btn-primary" onClick={openConsole}>
                  <Icon name="terminal" size={14} /> Open Agent console
                </button>
              ) : null}
              <button type="button" className="btn" onClick={() => onOpenChange(false)}>
                Done
              </button>
            </div>
          </div>
        </div>
      </GlassDialogContent>
    </GlassDialog>
  );
}
