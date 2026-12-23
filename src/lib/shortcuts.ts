import type { ArchiveController } from "./controller";

export const FOCUS_SEARCH_EVENT = "memento:focus-search";

function isTypingTarget(target: EventTarget | undefined): boolean {
  if (typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function isActivatable(target: EventTarget | undefined): boolean {
  if (typeof Element === "undefined" || !(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      "button, a[href], summary, [role='button'], [role='link'], [role='menuitem'], [role='tab']",
    ),
  );
}

/** Single-key browsing shortcuts. Typing and open dialogs are left alone. */
export function installShortcuts(target: EventTarget, controller: ArchiveController): () => void {
  const handler = (event: Event) => {
    if (!(event instanceof KeyboardEvent) || event.defaultPrevented) return;
    const state = controller.store.getSnapshot();
    const focused = event.composedPath()[0];
    const typing = isTypingTarget(focused);

    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      if (state.dialog) controller.closeCategoryDialog();
      if (state.mediaViewer) controller.closeMediaViewer();
      window.dispatchEvent(new Event(FOCUS_SEARCH_EVENT));
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (state.dialog || state.mediaViewer) return;

    if (typing) {
      if (event.key === "Escape" && focused instanceof HTMLElement) focused.blur();
      return;
    }

    switch (event.key) {
      case "/":
        event.preventDefault();
        window.dispatchEvent(new Event(FOCUS_SEARCH_EVENT));
        break;
      case "j":
      case "ArrowDown":
        event.preventDefault();
        controller.moveSelection(1);
        break;
      case "k":
      case "ArrowUp":
        event.preventDefault();
        controller.moveSelection(-1);
        break;
      case "o":
        if (state.selectedPostId) {
          event.preventDefault();
          controller.openSelected();
        }
        break;
      case "Enter":
        if (isActivatable(focused)) return;
        if (state.selectedPostId) {
          event.preventDefault();
          controller.openSelected();
        }
        break;
      case "c":
        event.preventDefault();
        controller.openCategoryDialog(null, state.selectedPostId);
        break;
      case "Escape":
        if (state.selectedPostId) controller.selectPost(null);
        break;
    }
  };

  target.addEventListener("keydown", handler);
  return () => target.removeEventListener("keydown", handler);
}
