import {
  BRIDGE_CHANNEL,
  type BridgeToUi,
  isBridgeMessage,
  type PageResult,
  type RouteResult,
  UI_CHANNEL,
  type XRoute,
} from "./bridge";
import type { QueryDescriptor } from "./types";

export interface BridgeClient {
  fetchPage(query: QueryDescriptor): Promise<PageResult>;
  fetchRoute(route: XRoute): Promise<RouteResult>;
  onMessage(listener: (message: BridgeToUi) => void): () => void;
  dispose(): void;
}

interface Pending {
  resolve: (result: PageResult | RouteResult) => void;
  timer: ReturnType<typeof setTimeout>;
}

export function createBridgeClient(timeoutMs = 30_000): BridgeClient {
  const pending = new Map<string, Pending>();
  const listeners = new Set<(message: BridgeToUi) => void>();
  let counter = 0;

  const onWindowMessage = (event: MessageEvent) => {
    if (event.source !== window || !isBridgeMessage(event.data)) return;
    const message = event.data;
    if (message.type === "fetch-result" || message.type === "route-result") {
      const waiting = pending.get(message.requestId);
      if (!waiting) return;
      pending.delete(message.requestId);
      clearTimeout(waiting.timer);
      waiting.resolve(message.result);
      return;
    }
    for (const listener of listeners) listener(message);
  };
  window.addEventListener("message", onWindowMessage);

  const request = (message: Record<string, unknown>, fallback: () => PageResult | RouteResult) => {
    counter += 1;
    const requestId = `memento-${Date.now()}-${counter}`;
    return new Promise<PageResult | RouteResult>((resolve) => {
      const timer = setTimeout(() => {
        pending.delete(requestId);
        resolve(fallback());
      }, timeoutMs);
      pending.set(requestId, { resolve, timer });
      window.postMessage({ ...message, channel: UI_CHANNEL, requestId }, window.location.origin);
    });
  };

  return {
    async fetchPage(query) {
      const result = await request({ type: "fetch-page", query }, () => ({
        ok: false as const,
        status: 0,
        error: "X did not respond",
      }));
      return result as PageResult;
    },
    async fetchRoute(route) {
      const result = await request({ type: "fetch-route", route }, () => ({
        ok: false as const,
        error: "X did not respond",
      }));
      return result as RouteResult;
    },
    onMessage(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {
      window.removeEventListener("message", onWindowMessage);
      for (const waiting of pending.values()) clearTimeout(waiting.timer);
      pending.clear();
      listeners.clear();
    },
  };
}

export { BRIDGE_CHANNEL };
