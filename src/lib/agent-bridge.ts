import { type AgentToolContext, executeAgentTool } from "./agent-tools";
import type { ArchiveService } from "./archive-service";
import type { Category, SyncMeta } from "./types";

export const NATIVE_HOST_NAME = "com.memento.archive";

export interface AgentBridgeStatus {
  enabled: boolean;
  connected: boolean;
  lastError: string | null;
  hostName: string;
}

export interface AgentStatusRequest {
  type: "agent:status";
}

export function isAgentStatusRequest(value: unknown): value is AgentStatusRequest {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    (value as Record<string, unknown>).type === "agent:status"
  );
}

interface NativeRequest {
  id?: unknown;
  type?: unknown;
  name?: unknown;
  args?: unknown;
}

export interface AgentBridge {
  setEnabled(next: boolean): void;
  getStatus(): AgentBridgeStatus;
  dispose(): void;
}

/**
 * Connects Memento's background worker to the optional local Native Messaging
 * host (`com.memento.archive`). Strictly read-only, with zero network ports;
 * communication is local stdio IPC between Chrome and the user-installed host.
 */
export function createAgentBridge(options: {
  service: ArchiveService;
  loadCategories: () => Promise<Category[]>;
  loadSyncMeta: () => Promise<SyncMeta>;
}): AgentBridge {
  let enabled = false;
  let connected = false;
  let disposed = false;
  let lastError: string | null = null;
  let port: chrome.runtime.Port | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let backoffMs = 1500;

  const toolContext: AgentToolContext = {
    async getState() {
      const [allRes, categories, syncMeta] = await Promise.all([
        options.service.handle({ type: "archive:all" }),
        options.loadCategories(),
        options.loadSyncMeta(),
      ]);
      if (!allRes.ok) throw new Error(allRes.error);
      return { posts: allRes.posts, categories, syncMeta };
    },
  };

  const clearReconnect = () => {
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const scheduleReconnect = () => {
    if (!enabled || disposed || reconnectTimer !== null) return;
    const delay = backoffMs;
    backoffMs = Math.min(30_000, backoffMs * 2);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (enabled && !disposed) connect();
    }, delay);
  };

  const handleMessage = async (raw: unknown, activePort: chrome.runtime.Port) => {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return;
    const msg = raw as NativeRequest;
    const id = typeof msg.id === "string" || typeof msg.id === "number" ? msg.id : null;
    if (id === null) return;

    const reply = (payload: Record<string, unknown>) => {
      try {
        activePort.postMessage({ id, ...payload });
      } catch {
        // Port disconnected while fulfilling the request.
      }
    };

    if (msg.type === "ping") {
      reply({ ok: true, result: { pong: true, hostName: NATIVE_HOST_NAME } });
      return;
    }

    if (msg.type !== "tool" || typeof msg.name !== "string") {
      reply({ ok: false, error: "Invalid native bridge request" });
      return;
    }

    try {
      const outcome = await executeAgentTool(msg.name, msg.args, toolContext);
      if (outcome.ok) reply({ ok: true, result: outcome.result });
      else reply({ ok: false, error: outcome.error });
    } catch (error) {
      reply({
        ok: false,
        error: error instanceof Error ? error.message : "Agent tool execution failed",
      });
    }
  };

  const connect = () => {
    if (port || !enabled || disposed) return;
    if (typeof chrome === "undefined" || !chrome.runtime?.connectNative) {
      lastError = "Native messaging API is unavailable in this browser.";
      return;
    }
    try {
      const next = chrome.runtime.connectNative(NATIVE_HOST_NAME);
      port = next;
      connected = true;
      lastError = null;
      backoffMs = 1500;

      next.onMessage.addListener((msg: unknown) => {
        void handleMessage(msg, next);
      });
      next.onDisconnect.addListener(() => {
        const err = chrome.runtime.lastError?.message ?? null;
        if (port === next) port = null;
        connected = false;
        if (enabled && err) lastError = err;
        scheduleReconnect();
      });
    } catch (error) {
      connected = false;
      port = null;
      lastError = error instanceof Error ? error.message : "Could not connect to native host.";
      scheduleReconnect();
    }
  };

  const disconnect = () => {
    clearReconnect();
    const active = port;
    port = null;
    connected = false;
    if (active) {
      try {
        active.disconnect();
      } catch {
        // Already closed.
      }
    }
  };

  return {
    setEnabled(next) {
      enabled = next;
      if (!next) {
        lastError = null;
        backoffMs = 1500;
        disconnect();
        return;
      }
      connect();
    },
    getStatus() {
      return {
        enabled,
        connected,
        lastError,
        hostName: NATIVE_HOST_NAME,
      };
    },
    dispose() {
      disposed = true;
      enabled = false;
      disconnect();
    },
  };
}
