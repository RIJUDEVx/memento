import type { QueryDescriptor, SourceId } from "./types";

export const UI_CHANNEL = "memento-ui";
export const BRIDGE_CHANNEL = "memento-bridge";

export type XRoute = "/i/history" | "/i/history/likes";

export const ROUTE_FOR_SOURCE: Record<SourceId, XRoute> = {
  bookmarks: "/i/history",
  likes: "/i/history/likes",
};

export type BridgeToUi =
  | {
      channel: typeof BRIDGE_CHANNEL;
      type: "context";
      queries: Partial<Record<SourceId, QueryDescriptor>>;
    }
  | { channel: typeof BRIDGE_CHANNEL; type: "navigate"; href: string }
  | { channel: typeof BRIDGE_CHANNEL; type: "timeline-data"; payload: unknown }
  | { channel: typeof BRIDGE_CHANNEL; type: "fetch-result"; requestId: string; result: PageResult }
  | {
      channel: typeof BRIDGE_CHANNEL;
      type: "route-result";
      requestId: string;
      result: RouteResult;
    };

export type PageResult =
  { ok: true; payload: unknown } | { ok: false; status: number; error: string };

export type RouteResult =
  | { ok: true; queries: Partial<Record<SourceId, QueryDescriptor>>; payloads: unknown[] }
  | { ok: false; error: string };

export type UiToBridge =
  | { channel: typeof UI_CHANNEL; type: "fetch-page"; requestId: string; query: QueryDescriptor }
  | { channel: typeof UI_CHANNEL; type: "fetch-route"; requestId: string; route: XRoute };

const ALLOWED_OPERATIONS = new Set(["BookmarkTimeline", "likesQuery"]);

export function isQueryDescriptor(value: unknown): value is QueryDescriptor {
  if (typeof value !== "object" || value === null) return false;
  const query = value as Record<string, unknown>;
  return (
    typeof query.id === "string" &&
    /^[A-Za-z0-9_-]{1,80}$/.test(query.id) &&
    typeof query.name === "string" &&
    ALLOWED_OPERATIONS.has(query.name) &&
    typeof query.variables === "object" &&
    query.variables !== null &&
    !Array.isArray(query.variables)
  );
}

export function isXRoute(value: unknown): value is XRoute {
  return value === "/i/history" || value === "/i/history/likes";
}

export function isBridgeMessage(value: unknown): value is BridgeToUi {
  if (typeof value !== "object" || value === null) return false;
  const message = value as Record<string, unknown>;
  return message.channel === BRIDGE_CHANNEL && typeof message.type === "string";
}

export function isUiMessage(value: unknown): value is UiToBridge {
  if (typeof value !== "object" || value === null) return false;
  const message = value as Record<string, unknown>;
  return message.channel === UI_CHANNEL && typeof message.type === "string";
}
