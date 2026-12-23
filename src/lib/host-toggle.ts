import { TOGGLE_TAG } from "./host";

const SVG_NS = "http://www.w3.org/2000/svg";

const TOGGLE_CSS = `
:host {
  all: initial;
  position: fixed;
  right: 20px;
  bottom: 20px;
  z-index: 2147483647;
  color-scheme: light dark;
}

*, *::before, *::after {
  box-sizing: border-box;
}

.fab {
  --bg: light-dark(rgb(255 255 255 / 0.92), rgb(15 15 14 / 0.88));
  --bg-hover: light-dark(#f5f5f2, #1f1f1d);
  --border: light-dark(rgb(15 20 25 / 0.14), rgb(255 255 255 / 0.18));
  --border-hover: light-dark(rgb(15 20 25 / 0.24), rgb(255 255 255 / 0.28));
  --fg: light-dark(#0f1419, #f0f0eb);
  --accent: light-dark(#5b5bd6, #a5a0ff);
  --accent-soft: light-dark(rgb(91 91 214 / 0.12), rgb(165 160 255 / 0.18));
  --accent-contrast: light-dark(#ffffff, #16161b);
  --shadow:
    0 8px 24px -6px light-dark(rgb(15 20 25 / 0.18), rgb(0 0 0 / 0.62)),
    0 1px 3px light-dark(rgb(15 20 25 / 0.08), rgb(0 0 0 / 0.4));

  position: relative;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  padding: 0;
  border: 1px solid var(--border);
  border-radius: 14px;
  background: var(--bg);
  color: var(--fg);
  box-shadow: var(--shadow);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  cursor: pointer;
  user-select: none;
  transition:
    background 150ms ease,
    border-color 150ms ease,
    box-shadow 150ms ease,
    transform 160ms cubic-bezier(0.22, 1, 0.36, 1);
}

.fab:hover {
  background: var(--bg-hover);
  border-color: var(--border-hover);
  box-shadow:
    0 12px 28px -6px light-dark(rgb(15 20 25 / 0.24), rgb(0 0 0 / 0.7)),
    0 2px 6px light-dark(rgb(15 20 25 / 0.1), rgb(0 0 0 / 0.45));
  transform: translateY(-1px);
}

.fab:active {
  transform: translateY(0) scale(0.95);
}

.fab:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.icon {
  position: absolute;
  display: block;
  transition:
    opacity 180ms cubic-bezier(0.22, 1, 0.36, 1),
    transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
}

/* When viewing Memento (data-view="memento"), show the X icon to switch to X. */
.fab[data-view="memento"] .icon-x,
.fab[data-view="x"] .icon-memento {
  opacity: 1;
  transform: scale(1) rotate(0deg);
}

.fab[data-view="memento"] .icon-memento,
.fab[data-view="x"] .icon-x {
  opacity: 0;
  transform: scale(0.7) rotate(-10deg);
  pointer-events: none;
}

@media (prefers-reduced-motion: reduce) {
  .fab,
  .icon {
    transition-duration: 0.01ms !important;
  }
}
`;

function createSvgElement<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string>,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  return el;
}

function createXIcon(): SVGSVGElement {
  const svg = createSvgElement("svg", {
    class: "icon icon-x",
    width: "19",
    height: "19",
    viewBox: "0 0 24 24",
    "aria-hidden": "true",
    focusable: "false",
  });
  svg.appendChild(
    createSvgElement("path", {
      d: "M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z",
      fill: "currentColor",
    }),
  );
  return svg;
}

function createMementoIcon(): SVGSVGElement {
  const svg = createSvgElement("svg", {
    class: "icon icon-memento",
    width: "22",
    height: "22",
    viewBox: "0 0 28 28",
    "aria-hidden": "true",
    focusable: "false",
  });
  svg.appendChild(
    createSvgElement("rect", {
      x: "1",
      y: "1",
      width: "26",
      height: "26",
      rx: "8",
      fill: "var(--accent-soft)",
      stroke: "var(--accent)",
      "stroke-width": "1.6",
    }),
  );
  svg.appendChild(
    createSvgElement("path", {
      d: "M9.5 7.5h9a1.5 1.5 0 0 1 1.5 1.5v11.2a.6.6 0 0 1-.96.48L14 16.9l-5.04 3.78a.6.6 0 0 1-.96-.48V9a1.5 1.5 0 0 1 1.5-1.5Z",
      fill: "var(--accent)",
    }),
  );
  svg.appendChild(
    createSvgElement("circle", {
      cx: "14",
      cy: "12.4",
      r: "1.7",
      fill: "var(--accent-contrast)",
    }),
  );
  return svg;
}

export interface HostToggle {
  setState(visible: boolean, active: boolean): void;
  ensureAttached(): void;
  dispose(): void;
}

/**
 * One persistent isolated Shadow DOM floating action button pinned to the
 * bottom-right corner on /i/history (while Memento is globally enabled),
 * styled like X's Grok and Chat corner buttons. Shows the X mark while inside
 * Memento and Memento's bookmark mark while viewing X's native History page.
 */
export function createHostToggle(options: { onToggle: () => void }): HostToggle {
  let host: HTMLElement | null = null;
  let button: HTMLButtonElement | null = null;
  let visible = false;
  let active = true;

  const syncButton = () => {
    if (!button) return;
    button.dataset.view = active ? "memento" : "x";
    button.setAttribute(
      "aria-label",
      active ? "View X History in this tab" : "Switch back to Memento",
    );
    button.title = active
      ? "View X's native History page in this tab"
      : "Switch back to Memento in this tab";
  };

  const ensureElement = (): HTMLElement => {
    if (host) return host;
    host = document.createElement(TOGGLE_TAG);
    const shadow = host.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = TOGGLE_CSS;
    shadow.appendChild(style);

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "fab";
    btn.appendChild(createXIcon());
    btn.appendChild(createMementoIcon());

    btn.addEventListener("click", (event) => {
      event.stopPropagation();
      options.onToggle();
    });

    button = btn;
    syncButton();
    shadow.appendChild(btn);
    return host;
  };

  const attach = () => {
    if (!visible || !document.body) return;
    const el = ensureElement();
    syncButton();
    if (!document.body.contains(el)) document.body.appendChild(el);
  };

  return {
    setState(nextVisible, nextActive) {
      visible = nextVisible;
      active = nextActive;
      if (!nextVisible) {
        host?.remove();
        return;
      }
      attach();
    },
    ensureAttached() {
      if (visible) attach();
    },
    dispose() {
      visible = false;
      host?.remove();
      host = null;
      button = null;
    },
  };
}
