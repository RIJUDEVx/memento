import { useState } from "react";

import Icon from "@/components/Icon";
import { formatDuration } from "@/lib/format";
import type { MediaItem } from "@/lib/types";
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogTitle } from "@/ui/Dialog";

function singleAspect(item: MediaItem): string | undefined {
  if (!item.width || !item.height || item.width <= 0 || item.height <= 0) return undefined;
  const ratio = item.width / item.height;
  const clamped = Math.min(16 / 9, Math.max(4 / 5, ratio));
  return `${clamped}`;
}

function stopLightboxKeys(event: React.KeyboardEvent) {
  // Keep feed shortcuts (j/k/o/c, arrows) from firing behind the lightbox.
  // Enter/Space stay available so focused buttons (Close, Prev/Next) still work.
  if (event.key === "ArrowUp" || event.key === "ArrowDown") {
    event.stopPropagation();
    event.preventDefault();
    return;
  }
  if (event.key.length === 1 && event.key !== " ") {
    event.stopPropagation();
    event.preventDefault();
  }
}

export default function MediaGrid({
  media,
  compact = false,
}: {
  media: MediaItem[];
  compact?: boolean;
}) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  if (media.length === 0) return null;
  const visible = media.slice(0, 4);
  const extra = media.length - visible.length;
  const openItem = openIndex !== null ? visible[openIndex] : null;

  const step = (delta: number) => {
    setOpenIndex((current) =>
      current === null ? current : (current + delta + visible.length) % visible.length,
    );
  };

  return (
    <>
      <div className={`media-grid ${compact ? "is-compact" : ""}`} data-count={visible.length}>
        {visible.map((item, index) => {
          const isVideo = item.kind !== "photo";
          return (
            <button
              key={item.id}
              type="button"
              className="media-cell"
              style={
                visible.length === 1 && !compact ? { aspectRatio: singleAspect(item) } : undefined
              }
              onClick={(event) => {
                event.stopPropagation();
                setOpenIndex(index);
              }}
              title={item.alt ?? (isVideo ? "Play video" : "View image")}
              aria-label={item.alt ?? (isVideo ? "Play video" : "View image")}
            >
              <img
                src={item.url}
                alt={item.alt ?? (isVideo ? "Video poster" : "Post image")}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
              />
              {isVideo ? (
                <span className="media-play" aria-hidden="true">
                  <Icon name="play" size={16} />
                </span>
              ) : null}
              {isVideo && item.durationMs ? (
                <span className="media-duration">{formatDuration(item.durationMs)}</span>
              ) : null}
              {isVideo ? (
                <span className="media-kind-badge">{item.kind === "gif" ? "GIF" : "Video"}</span>
              ) : null}
              {index === visible.length - 1 && extra > 0 ? (
                <span className="media-more">+{extra}</span>
              ) : null}
            </button>
          );
        })}
      </div>
      {openItem ? (
        <GlassDialog
          open
          onOpenChange={(open) => {
            if (!open) setOpenIndex(null);
          }}
        >
          <GlassDialogContent size="lg" placement="center">
            <div
              className="lightbox"
              onKeyDown={(event) => {
                if (event.key === "ArrowLeft") {
                  event.stopPropagation();
                  step(-1);
                } else if (event.key === "ArrowRight") {
                  event.stopPropagation();
                  step(1);
                } else {
                  stopLightboxKeys(event);
                }
              }}
            >
              <div className="lightbox-head">
                <GlassDialogTitle>
                  {openItem.alt ??
                    (openItem.kind === "photo"
                      ? "Image"
                      : openItem.kind === "gif"
                        ? "GIF"
                        : "Video")}
                </GlassDialogTitle>
                <span
                  className="lightbox-count"
                  aria-label={`Item ${openIndex! + 1} of ${visible.length}`}
                >
                  {openIndex! + 1} / {visible.length}
                </span>
                <GlassDialogClose label="Close viewer">
                  <Icon name="cancel" size={16} />
                </GlassDialogClose>
              </div>
              <div className="lightbox-body">
                {openItem.kind !== "photo" && openItem.videoUrl ? (
                  <video
                    key={openItem.id}
                    src={openItem.videoUrl}
                    poster={openItem.url}
                    controls
                    autoPlay
                    playsInline
                    className="lightbox-media"
                  />
                ) : (
                  <img
                    key={openItem.id}
                    src={openItem.url}
                    alt={openItem.alt ?? "Post image"}
                    className="lightbox-media"
                    referrerPolicy="no-referrer"
                  />
                )}
                {openItem.alt ? <p className="lightbox-alt">{openItem.alt}</p> : null}
                {visible.length > 1 ? (
                  <div className="lightbox-nav">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => step(-1)}
                      aria-label="Previous item"
                    >
                      ← Previous
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => step(1)}
                      aria-label="Next item"
                    >
                      Next →
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          </GlassDialogContent>
        </GlassDialog>
      ) : null}
    </>
  );
}
