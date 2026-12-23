import { homedir } from "node:os";
import { join } from "node:path";

export const NATIVE_HOST_NAME = "com.memento.archive";

export function mementoHomeDir(): string {
  return process.env.MEMENTO_HOME?.trim() || join(homedir(), ".memento");
}

export function defaultSocketPath(): string {
  return process.env.MEMENTO_SOCKET?.trim() || join(mementoHomeDir(), "agent.sock");
}

export function defaultSnapshotPath(): string {
  return process.env.MEMENTO_SNAPSHOT?.trim() || join(mementoHomeDir(), "snapshot.json");
}

/** Encode a JSON message with Chrome Native Messaging's 4-byte little-endian length prefix. */
export function encodeNativeMessage(payload: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(payload), "utf8");
  const header = Buffer.alloc(4);
  header.writeUInt32LE(body.length, 0);
  return Buffer.concat([header, body]);
}

/** Streaming decoder for Chrome Native Messaging length-prefixed JSON frames. */
export function createNativeDecoder(
  onMessage: (message: unknown) => void,
  onError?: (error: Error) => void,
): (chunk: Buffer) => void {
  let pending: Buffer = Buffer.alloc(0);
  return (chunk: Buffer) => {
    pending = pending.length === 0 ? chunk : Buffer.concat([pending, chunk]);
    while (pending.length >= 4) {
      const length = pending.readUInt32LE(0);
      if (length > 64 * 1024 * 1024) {
        onError?.(new Error(`Native message exceeds 64MB limit (${length} bytes)`));
        pending = Buffer.alloc(0);
        return;
      }
      if (pending.length < 4 + length) return;
      const body = pending.subarray(4, 4 + length);
      pending = pending.subarray(4 + length);
      try {
        onMessage(JSON.parse(body.toString("utf8")));
      } catch (error) {
        onError?.(error instanceof Error ? error : new Error("Invalid JSON from native host"));
      }
    }
  };
}
