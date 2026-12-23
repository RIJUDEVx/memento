export const HOST_TAG = "memento-ui";
export const TOGGLE_TAG = "memento-toggle";
const EARLY_STYLE_ID = "memento-early-style";

export function isHistoryPath(pathname = location.pathname): boolean {
  return /^\/i\/history\/?$/.test(pathname);
}

/**
 * Runs at document_start before X paints: neutral canvas and hide X's own
 * History page so our UI is the only thing that appears.
 */
export function injectEarlyHostStyles(): void {
  if (document.getElementById(EARLY_STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = EARLY_STYLE_ID;
  style.textContent = `
    html { color-scheme: light dark; }
    html, body {
      background: light-dark(#f5f5f2, #121211) !important;
      margin: 0 !important;
      padding: 0 !important;
      min-height: 100% !important;
      overflow: hidden !important;
    }
    body > *:not(${HOST_TAG}):not(${TOGGLE_TAG}) {
      display: none !important;
    }
    ${HOST_TAG} {
      display: block !important;
      width: 100% !important;
      height: 100vh !important;
    }
  `;
  (document.head ?? document.documentElement).appendChild(style);
}

export function removeEarlyHostStyles(): void {
  document.getElementById(EARLY_STYLE_ID)?.remove();
}
