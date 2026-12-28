import CopyButton from "@/components/CopyButton";
import type { AgentBridgeStatus } from "@/lib/agent-bridge";
import {
  buildMcpInstallCommand,
  buildMcpServerConfig,
  buildOfflineCliCommand,
} from "@/lib/agent-console";
import { AGENT_TOOLS } from "@/lib/agent-tools";

export default function AgentSetupPanel({
  extId,
  webMcpState,
  agentAccess,
  bridgeStatus,
  onToggleBridge,
}: {
  extId: string;
  webMcpState: "checking" | "registered" | "unsupported";
  agentAccess: boolean;
  bridgeStatus: AgentBridgeStatus | null;
  onToggleBridge: (next: boolean) => void;
}) {
  const installCommand = buildMcpInstallCommand(extId);
  const mcpConfig = buildMcpServerConfig();
  const offlineCommand = buildOfflineCliCommand();

  return (
    <section className="agent-setup-panel" aria-label="Connect an AI agent">
      <div className="agent-console-cards">
        <div className="agent-info-card">
          <strong>WebMCP (in-browser agents)</strong>
          <span className={`agent-status ${webMcpState === "registered" ? "is-connected" : ""}`}>
            {webMcpState === "registered"
              ? `${AGENT_TOOLS.length} read-only tools registered on modelContext`
              : webMcpState === "checking"
                ? "Checking browser support…"
                : "Not exposed by this browser. Use the console or local MCP server below."}
          </span>
        </div>

        <label className="agent-toggle-card">
          <div>
            <strong>Native MCP bridge (CLI &amp; desktop agents)</strong>
            <span className={`agent-status ${bridgeStatus?.connected ? "is-connected" : ""}`}>
              {bridgeStatus?.connected
                ? `Connected · ${bridgeStatus.hostName}`
                : agentAccess
                  ? (bridgeStatus?.lastError ?? "Waiting for native host")
                  : "Off — no native host connection"}
            </span>
          </div>
          <input
            type="checkbox"
            checked={agentAccess}
            onChange={(event) => onToggleBridge(event.target.checked)}
            aria-label="Enable native MCP bridge"
          />
        </label>
      </div>

      <div className="agent-setup-grid">
        <div className="agent-section">
          <div className="agent-section-head">
            <span className="field-label">1. Install native host (live read-only)</span>
            <CopyButton value={installCommand} />
          </div>
          <pre className="agent-code">{installCommand}</pre>
          <span className="field-hint">
            Or run offline against an exported snapshot: <code>{offlineCommand}</code>
          </span>
        </div>

        <div className="agent-section">
          <div className="agent-section-head">
            <span className="field-label">2. MCP server config</span>
            <CopyButton value={mcpConfig} />
          </div>
          <pre className="agent-code">{mcpConfig}</pre>
        </div>
      </div>
    </section>
  );
}
