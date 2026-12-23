import { defineContentScript } from "wxt/utils/define-content-script";

import {
  BRIDGE_CHANNEL,
  type BridgeToUi,
  isQueryDescriptor,
  isUiMessage,
  isXRoute,
  type PageResult,
  type RouteResult,
  type XRoute,
} from "@/lib/bridge";
import { isHistoryPath } from "@/lib/host";
import { timelineSource } from "@/lib/timeline";
import { inspectTsrScripts } from "@/lib/tsr";
import type { QueryDescriptor } from "@/lib/types";

const BEARER =
  "AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA";
const MAX_CAPTURED_CHARS = 6_000_000;

function post(message: BridgeToUi): void {
  window.postMessage(message, window.location.origin);
}

function readCsrfToken(): string | null {
  for (const part of document.cookie.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === "ct0") return rest.join("=") || null;
  }
  return null;
}

function isTimelineScript(text: string): boolean {
  return text.includes('value:"') || text.includes("$_TSR") || text.includes("$R=>");
}

function routeUrl(route: XRoute): string {
  return `${window.location.origin}${route}`;
}

async function fetchRoute(originalFetch: typeof window.fetch, route: XRoute): Promise<RouteResult> {
  try {
    const response = await originalFetch(routeUrl(route), {
      credentials: "include",
      headers: { accept: "text/html,application/xhtml+xml,*/*;q=0.8" },
    });
    if (!response.ok) {
      return { ok: false, error: `X returned status ${response.status} for ${route}` };
    }
    const html = await response.text();
    const doc = new DOMParser().parseFromString(html, "text/html");
    const scripts: string[] = [];
    for (const script of doc.querySelectorAll("script")) {
      if (script.getAttribute("src")) continue;
      const text = script.textContent ?? "";
      if (text) scripts.push(text);
    }
    const inspection = inspectTsrScripts(scripts);
    return {
      ok: true,
      queries: inspection.queries,
      payloads: inspection.payloads.filter((payload) => timelineSource(payload) !== null),
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Could not read X History",
    };
  }
}

export default defineContentScript({
  matches: ["https://x.com/*", "https://twitter.com/*"],
  runAt: "document_start",
  world: "MAIN",
  main() {
    // Client-side navigation (X's router and browser back/forward) happens in
    // the page world. Tell the isolated content script so it can show or hide
    // Memento as the URL enters or leaves History.
    let lastHref = location.href;
    const announceNavigation = () => {
      if (location.href === lastHref) return;
      lastHref = location.href;
      post({ channel: BRIDGE_CHANNEL, type: "navigate", href: lastHref });
    };
    for (const method of ["pushState", "replaceState"] as const) {
      const original = history[method].bind(history) as (...args: unknown[]) => void;
      history[method] = (...args: Parameters<(typeof history)[typeof method]>): void => {
        original(...args);
        announceNavigation();
      };
    }
    window.addEventListener("popstate", announceNavigation);
    const navigation = (window as Window & { navigation?: EventTarget }).navigation;
    navigation?.addEventListener("currententrychange", announceNavigation);

    const originalFetch = window.fetch.bind(window);
    const capture = isHistoryPath(location.pathname);
    const scripts: string[] = [];
    let capturedChars = 0;
    const seen = new WeakSet<HTMLScriptElement>();

    const remember = (script: HTMLScriptElement) => {
      if (seen.has(script) || script.src) return;
      seen.add(script);
      const text = script.textContent ?? "";
      if (!text || !isTimelineScript(text)) return;
      if (capturedChars + text.length > MAX_CAPTURED_CHARS) return;
      capturedChars += text.length;
      scripts.push(text);
    };

    const scan = (node: Node) => {
      if (node instanceof HTMLScriptElement) {
        remember(node);
        return;
      }
      if (!(node instanceof Element)) return;
      for (const script of node.querySelectorAll("script")) remember(script);
    };

    if (capture) {
      const observer = new MutationObserver((records) => {
        for (const record of records) {
          for (const node of record.addedNodes) scan(node);
        }
      });
      observer.observe(document, { childList: true, subtree: true });
      for (const script of document.querySelectorAll("script")) remember(script);

      let announced = false;
      const announceCaptured = () => {
        if (announced) return;
        announced = true;
        observer.disconnect();
        for (const script of document.querySelectorAll("script")) remember(script);
        const inspection = inspectTsrScripts(scripts);
        if (Object.keys(inspection.queries).length > 0) {
          post({ channel: BRIDGE_CHANNEL, type: "context", queries: inspection.queries });
        }
        for (const payload of inspection.payloads) {
          if (timelineSource(payload))
            post({ channel: BRIDGE_CHANNEL, type: "timeline-data", payload });
        }
      };
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", announceCaptured, { once: true });
      } else {
        announceCaptured();
      }

      // If X's own app loads more history (or a tab switch calls GraphQL), archive it too.
      const patchedFetch: typeof window.fetch = async (input, init) => {
        const response = await originalFetch(input, init);
        const url =
          typeof input === "string"
            ? input
            : input instanceof Request
              ? input.url
              : input.toString();
        if (
          url.includes("/graphql/") &&
          response.ok &&
          response.headers.get("content-type")?.includes("json")
        ) {
          response
            .clone()
            .json()
            .then((payload: unknown) => {
              if (timelineSource(payload))
                post({ channel: BRIDGE_CHANNEL, type: "timeline-data", payload });
            })
            .catch(() => {});
        }
        return response;
      };
      window.fetch = patchedFetch;
    }

    async function fetchGraphql(query: QueryDescriptor): Promise<PageResult> {
      const csrf = readCsrfToken();
      if (!csrf) return { ok: false, status: 401, error: "No X session cookie found" };
      const url = `https://api.x.com/graphql/${query.id}/${query.name}?variables=${encodeURIComponent(
        JSON.stringify(query.variables),
      )}`;
      try {
        const response = await originalFetch(url, {
          credentials: "include",
          headers: {
            authorization: `Bearer ${BEARER}`,
            "x-csrf-token": csrf,
            "x-twitter-active-user": "yes",
            "x-twitter-auth-type": "OAuth2Session",
            "x-twitter-client-language": "en",
            "content-type": "application/json",
          },
        });
        const text = await response.text();
        if (!response.ok) {
          return {
            ok: false,
            status: response.status,
            error: text.slice(0, 200) || response.statusText || `HTTP ${response.status}`,
          };
        }
        try {
          return { ok: true, payload: JSON.parse(text) as unknown };
        } catch {
          return { ok: false, status: response.status, error: "X returned a non-JSON response" };
        }
      } catch (error) {
        return {
          ok: false,
          status: 0,
          error: error instanceof Error ? error.message : "Network error",
        };
      }
    }

    window.addEventListener("message", (event) => {
      if (event.source !== window || !isUiMessage(event.data)) return;
      const message = event.data;
      if (typeof message.requestId !== "string") return;
      if (message.type === "fetch-page") {
        if (!isQueryDescriptor(message.query)) {
          post({
            channel: BRIDGE_CHANNEL,
            type: "fetch-result",
            requestId: message.requestId,
            result: { ok: false, status: 400, error: "Unsupported GraphQL request" },
          });
          return;
        }
        void fetchGraphql(message.query).then((result) => {
          post({
            channel: BRIDGE_CHANNEL,
            type: "fetch-result",
            requestId: message.requestId,
            result,
          });
        });
        return;
      }
      if (message.type === "fetch-route") {
        if (!isXRoute(message.route)) return;
        void fetchRoute(originalFetch, message.route).then((result) => {
          post({
            channel: BRIDGE_CHANNEL,
            type: "route-result",
            requestId: message.requestId,
            result,
          });
        });
      }
    });
  },
});
