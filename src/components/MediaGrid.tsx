import { useController } from "@/components/AppContext";
import Icon from "@/components/Icon";
import { rememberMediaTrigger } from "@/components/MediaLightbox";
import { feedImageUrl, formatDuration } from "@/lib/format";
import type { MediaItem } from "@/lib/types";

function singleAspect(item: MediaItem): string | undefined {
  if (!item.width || !item.height || item.width <= 0 || item.height <= 0) return undefined;
  const ratio = item.width / item.height;
  const clamped = Math.min(16 / 9, Math.max(4 / 5, ratio));
  return `${clamped}`;
}

export default function MediaGrid({
  media,
  compact = false,
}: {
  media: MediaItem[];
  compact?: boolean;
}) {
  const controller = useController();
  if (media.length === 0) return null;
  const visible = media.slice(0, 4);
  const extra = media.length - visible.length;

  return (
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
              rememberMediaTrigger(event.currentTarget);
              controller.openMediaViewer(media, index);
            }}
            title={item.alt ?? (isVideo ? "Play video" : "View image")}
            aria-label={item.alt ?? (isVideo ? "Play video" : "View image")}
          >
            <img
              src={feedImageUrl(item.url)}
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
  );
}
