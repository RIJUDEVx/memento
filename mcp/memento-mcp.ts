import { existsSync, readFileSync } from "node:fs";
import { createConnection } from "node:net";

import {
  AGENT_TOOLS,
  type ArchiveSnapshot,
  executeAgentTool,
  isArchiveSnapshot,
} from "../src/lib/agent-tools";
import { defaultSnapshotPath, defaultSocketPath } from "./protocol";

interface JsonRpcRequest {
  jsonrpc?: unknown;
  id?: string | number | null;
  method?: unknown;
  params?: Record<string, unknown>;
}

const args = process.argv.slice(2);
const argValue = (flag: string): string | undefined => {
  const index = args.indexOf(flag);
  if (index >= 0 && index + 1 < args.length) return args[index + 1];
  return undefined;
};

const explicitSnapshot = argValue("--snapshot");
const socketPath = argValue("--socket") ?? defaultSocketPath();
const snapshotPath = explicitSnapshot ?? defaultSnapshotPath();
const PROTOCOL_VERSION = "2025-03-26";

let rpcSeq = 0;

function callLiveBridge(
  payload: Record<string, unknown>,
  timeoutMs = 15_000,
): Promise<{ ok: true; result: unknown } | { ok: false; error: string } | null> {
  if (explicitSnapshot || !existsSync(socketPath)) return Promise.resolve(null);
  return new Promise((resolve) => {
    const id = `mcp-${(rpcSeq += 1)}`;
    let settled = false;
    let buffer = "";
    const finish = (
      outcome: { ok: true; result: unknown } | { ok: false; error: string } | null,
    ) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      resolve(outcome);
    };
    const socket = createConnection(socketPath);
    const timer = setTimeout(
      () => finish({ ok: false, error: "Live bridge timed out" }),
      timeoutMs,
    );
    socket.setEncoding("utf8");
    socket.on("connect", () => {
      socket.write(`${JSON.stringify({ ...payload, id })}\n`);
    });
    socket.on("data", (chunk: string) => {
      buffer += chunk;
      const newline = buffer.indexOf("\n");
      if (newline < 0) return;
      const line = buffer.slice(0, newline).trim();
      if (!line) return;
      try {
        const msg = JSON.parse(line) as Record<string, unknown>;
        if (msg.ok === true) finish({ ok: true, result: msg.result });
        else
          finish({ ok: false, error: typeof msg.error === "string" ? msg.error : "Bridge error" });
      } catch {
        finish({ ok: false, error: "Invalid JSON from Memento live bridge" });
      }
    });
    socket.on("error", () => finish(null));
    socket.on("end", () => finish(null));
  });
}

function loadSnapshot(): ArchiveSnapshot | null {
  if (!existsSync(snapshotPath)) return null;
  const parsed: unknown = JSON.parse(readFileSync(snapshotPath, "utf8"));
  if (!isArchiveSnapshot(parsed)) {
    throw new Error(`Invalid Memento snapshot file at ${snapshotPath}`);
  }
  return parsed;
}

async function runTool(
  name: string,
  toolArgs: unknown,
): Promise<{ ok: true; result: unknown } | { ok: false; error: string }> {
  const live = await callLiveBridge({ type: "tool", name, args: toolArgs ?? {} });
  if (live !== null) return live;

  let snapshot: ArchiveSnapshot | null;
  try {
    snapshot = loadSnapshot();
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Failed to read snapshot file",
    };
  }
  if (!snapshot) {
    return {
      ok: false,
      error: [
        "No live Memento bridge or snapshot file found.",
        `Checked socket: ${socketPath}`,
        `Checked snapshot: ${snapshotPath}`,
        "Either export a snapshot from Memento (Agent -> Export snapshot) to that path, pass --snapshot <path>, or enable Agent access and run `bun run mcp:install`.",
      ].join(" "),
    };
  }
  return executeAgentTool(name, toolArgs, {
    async getState() {
      return {
        posts: snapshot.posts,
        categories: snapshot.categories,
        syncMeta: snapshot.syncMeta,
      };
    },
  });
}

const RESOURCES = [
  {
    uri: "memento://archive/stats",
    name: "Archive statistics",
    description: "Summary counts, date range, top authors, and category group totals.",
    mimeType: "application/json",
  },
  {
    uri: "memento://archive/categories",
    name: "Categories and rules",
    description: "All Memento categories grouped like the sidebar with rules and live counts.",
    mimeType: "application/json",
  },
  {
    uri: "memento://archive/digest",
    name: "Recent bookmarks digest",
    description: "Markdown digest of the 40 newest archived bookmarks.",
    mimeType: "text/markdown",
  },
];

function send(payload: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...payload })}\n`);
}

function sendError(id: string | number | null, code: number, message: string): void {
  send({ id, error: { code, message } });
}

async function handleRequest(req: JsonRpcRequest): Promise<void> {
  const method = typeof req.method === "string" ? req.method : "";
  const id = typeof req.id === "string" || typeof req.id === "number" ? req.id : null;

  // Notifications have no id and expect no reply.
  if (id === null || method.startsWith("notifications/")) return;

  switch (method) {
    case "initialize": {
      const requested =
        typeof req.params?.protocolVersion === "string"
          ? req.params.protocolVersion
          : PROTOCOL_VERSION;
      send({
        id,
        result: {
          protocolVersion: requested === "2024-11-05" ? "2024-11-05" : PROTOCOL_VERSION,
          capabilities: {
            tools: { listChanged: false },
            resources: { listChanged: false },
          },
          serverInfo: {
            name: "memento",
            version: "0.1.0",
          },
        },
      });
      return;
    }

    case "ping":
      send({ id, result: {} });
      return;

    case "tools/list":
      send({
        id,
        result: {
          tools: AGENT_TOOLS.map((tool) => ({
            name: tool.name,
            title: tool.title,
            description: tool.description,
            inputSchema: tool.inputSchema,
            annotations: tool.annotations,
          })),
        },
      });
      return;

    case "tools/call": {
      const params = req.params ?? {};
      const name = typeof params.name === "string" ? params.name : "";
      if (!name) {
        sendError(id, -32602, "Tool name is required");
        return;
      }
      const outcome = await runTool(name, params.arguments);
      if (!outcome.ok) {
        send({
          id,
          result: {
            isError: true,
            content: [{ type: "text", text: outcome.error }],
          },
        });
        return;
      }
      send({
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(outcome.result, null, 2) }],
        },
      });
      return;
    }

    case "resources/list":
      send({ id, result: { resources: RESOURCES } });
      return;

    case "resources/read": {
      const uri = typeof req.params?.uri === "string" ? req.params.uri : "";
      if (uri === "memento://archive/stats") {
        const out = await runTool("memento_stats", {});
        if (!out.ok) {
          sendError(id, -32000, out.error);
          return;
        }
        send({
          id,
          result: {
            contents: [
              { uri, mimeType: "application/json", text: JSON.stringify(out.result, null, 2) },
            ],
          },
        });
        return;
      }
      if (uri === "memento://archive/categories") {
        const out = await runTool("memento_list_categories", {});
        if (!out.ok) {
          sendError(id, -32000, out.error);
          return;
        }
        send({
          id,
          result: {
            contents: [
              { uri, mimeType: "application/json", text: JSON.stringify(out.result, null, 2) },
            ],
          },
        });
        return;
      }
      if (uri === "memento://archive/digest") {
        const out = await runTool("memento_export_digest", { limit: 40, format: "markdown" });
        if (!out.ok) {
          sendError(id, -32000, out.error);
          return;
        }
        const markdown =
          typeof out.result === "object" && out.result !== null
            ? String((out.result as Record<string, unknown>).markdown ?? "")
            : "";
        send({
          id,
          result: {
            contents: [{ uri, mimeType: "text/markdown", text: markdown }],
          },
        });
        return;
      }
      sendError(id, -32002, `Unknown resource: ${uri}`);
      return;
    }

    default:
      sendError(id, -32601, `Method not found: ${method}`);
  }
}

let stdinBuffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk: string) => {
  stdinBuffer += chunk;
  let newline = stdinBuffer.indexOf("\n");
  while (newline >= 0) {
    const line = stdinBuffer.slice(0, newline).trim();
    stdinBuffer = stdinBuffer.slice(newline + 1);
    newline = stdinBuffer.indexOf("\n");
    if (!line) continue;
    try {
      const parsed = JSON.parse(line) as JsonRpcRequest;
      void handleRequest(parsed);
    } catch {
      sendError(null, -32700, "Parse error");
    }
  }
});
