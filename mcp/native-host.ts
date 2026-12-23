import { chmodSync, existsSync, mkdirSync, unlinkSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { dirname } from "node:path";

import { createNativeDecoder, defaultSocketPath, encodeNativeMessage } from "./protocol";

const socketPath = defaultSocketPath();
const socketDir = dirname(socketPath);
const REQUEST_TIMEOUT_MS = 15_000;

interface PendingRequest {
  socket: Socket;
  clientId: string | number;
  timer: ReturnType<typeof setTimeout>;
}

let seq = 0;
const pending = new Map<string, PendingRequest>();

function writeJsonLine(socket: Socket, payload: Record<string, unknown>): void {
  if (socket.destroyed) return;
  socket.write(`${JSON.stringify(payload)}\n`);
}

function writeToChrome(payload: Record<string, unknown>): void {
  process.stdout.write(encodeNativeMessage(payload));
}

const decodeChrome = createNativeDecoder(
  (message) => {
    if (typeof message !== "object" || message === null || Array.isArray(message)) return;
    const msg = message as Record<string, unknown>;
    const wireId = typeof msg.id === "string" ? msg.id : null;
    if (!wireId) return;
    const entry = pending.get(wireId);
    if (!entry) return;
    pending.delete(wireId);
    clearTimeout(entry.timer);
    writeJsonLine(entry.socket, {
      ...msg,
      id: entry.clientId,
    });
  },
  () => {
    // Ignore malformed messages from stdin without crashing the socket bridge.
  },
);

process.stdin.on("data", (chunk: Buffer) => decodeChrome(chunk));

mkdirSync(socketDir, { recursive: true, mode: 0o700 });
if (existsSync(socketPath)) {
  try {
    unlinkSync(socketPath);
  } catch {
    // Ignore stale unlink failure; listen will report if truly busy.
  }
}

const server = createServer((socket) => {
  let buffer = "";
  socket.setEncoding("utf8");
  socket.on("data", (chunk: string) => {
    buffer += chunk;
    let newline = buffer.indexOf("\n");
    while (newline >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf("\n");
      if (!line) continue;
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(line) as Record<string, unknown>;
      } catch {
        writeJsonLine(socket, { id: null, ok: false, error: "Invalid JSON request" });
        continue;
      }
      const clientId =
        typeof parsed.id === "string" || typeof parsed.id === "number" ? parsed.id : null;
      if (clientId === null) {
        writeJsonLine(socket, { id: null, ok: false, error: "Request id is required" });
        continue;
      }
      const wireId = `r-${(seq += 1)}`;
      const timer = setTimeout(() => {
        const entry = pending.get(wireId);
        if (!entry) return;
        pending.delete(wireId);
        writeJsonLine(entry.socket, {
          id: entry.clientId,
          ok: false,
          error: "Timed out waiting for Memento extension response",
        });
      }, REQUEST_TIMEOUT_MS);
      pending.set(wireId, { socket, clientId, timer });
      writeToChrome({ ...parsed, id: wireId });
    }
  });
  socket.on("error", () => {
    // Client disconnected early.
  });
});

server.listen(socketPath, () => {
  try {
    chmodSync(socketPath, 0o600);
  } catch {
    // Best-effort permissions tightening.
  }
});

const cleanup = () => {
  for (const entry of pending.values()) {
    clearTimeout(entry.timer);
    writeJsonLine(entry.socket, {
      id: entry.clientId,
      ok: false,
      error: "Memento native bridge disconnected",
    });
  }
  pending.clear();
  try {
    server.close();
  } catch {
    // Ignore close errors during shutdown.
  }
  try {
    if (existsSync(socketPath)) unlinkSync(socketPath);
  } catch {
    // Ignore unlink errors during shutdown.
  }
  process.exit(0);
};

process.stdin.on("end", cleanup);
process.on("SIGINT", cleanup);
process.on("SIGTERM", cleanup);
