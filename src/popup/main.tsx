import { useCallback, useState } from "react";
import { createRoot } from "react-dom/client";

import BrandMark from "@/components/BrandMark";
import { loadSettings, onSettingsChanged, saveSettings } from "@/lib/storage";

import "@/styles/fonts.css";
import "@/styles/popup.css";

function Popup() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  const rootRef = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    let alive = true;
    loadSettings()
      .then((settings) => {
        if (alive) setEnabled(settings.enabled);
      })
      .catch(() => {
        if (alive) {
          setEnabled(true);
          setError("Could not read settings. Memento is treated as on.");
        }
      });
    const stop = onSettingsChanged((settings) => {
      if (alive) setEnabled(settings.enabled);
    });
    return () => {
      alive = false;
      stop();
    };
  }, []);

  const toggle = async (next: boolean) => {
    const previous = enabled;
    setEnabled(next);
    setError(null);
    try {
      const current = await loadSettings().catch(() => ({ enabled: !next, collapsedGroups: [] }));
      await saveSettings({ ...current, enabled: next });
    } catch {
      setEnabled(previous);
      setError("Could not save. Your setting was not changed.");
    }
  };

  return (
    <div ref={rootRef} className="popup-root">
      <header className="popup-head">
        <BrandMark size={26} />
        <div>
          <h1>Memento</h1>
          <p>X Bookmarks archive</p>
        </div>
      </header>

      <label className="popup-toggle">
        <span>
          <strong>Enable Memento</strong>
          <small>
            {enabled === null
              ? "Loading…"
              : enabled
                ? "On — History shows your archive"
                : "Off — History shows X as usual"}
          </small>
        </span>
        <input
          type="checkbox"
          checked={enabled ?? true}
          disabled={enabled === null}
          onChange={(event) => void toggle(event.target.checked)}
          aria-label="Enable Memento"
        />
      </label>

      {error ? (
        <p className="popup-error" role="alert">
          {error}
        </p>
      ) : null}

      <button
        type="button"
        className="popup-open"
        onClick={() => window.open("https://x.com/i/history", "_blank", "noopener,noreferrer")}
      >
        Open Bookmarks
      </button>
      <p className="popup-note">Local only. Bookmarks sync hourly; Likes are never fetched.</p>
    </div>
  );
}

const container = document.getElementById("root");
if (container) createRoot(container).render(<Popup />);
