import { getToolDefinition, TOOL_GROUPS, TOOL_SHORT_LABELS } from "@/lib/agent-console";
import type { AgentToolName } from "@/lib/agent-tools";

export default function AgentToolRail({
  selectedTool,
  onSelect,
}: {
  selectedTool: AgentToolName;
  onSelect: (tool: AgentToolName) => void;
}) {
  return (
    <aside className="agent-rail" aria-label="Read-only agent tools">
      {TOOL_GROUPS.map((group) => (
        <div key={group.id} className="agent-rail-group">
          <p className="nav-subheading">{group.label}</p>
          {group.tools.map((name) => {
            const tool = getToolDefinition(name);
            const active = name === selectedTool;
            return (
              <button
                key={name}
                type="button"
                className={`agent-rail-item ${active ? "is-active" : ""}`}
                aria-pressed={active}
                title={tool.description}
                onClick={() => onSelect(name)}
              >
                <span className="agent-rail-item-top">
                  <span className="agent-rail-title">{TOOL_SHORT_LABELS[name]}</span>
                  <span className="agent-tool-badge is-read">read</span>
                </span>
                <code className="agent-rail-name">{name}</code>
              </button>
            );
          })}
        </div>
      ))}
    </aside>
  );
}
