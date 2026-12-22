import Icon from "@/components/Icon";
import { formatDuration } from "@/lib/format";
import type { MediaItem } from "@/lib/types";

export default function MediaGrid({
  media,
  compact = false,
}: {
  media: MediaItem[];
  compact?: boolean;
}) {
  if (media.length === 0) return null;
  const visible = media.slice(0, 4);
  const extra = media.length - visible.length;

  return (
    <div className={`media-grid ${compact ? "is-compact" : ""}`} data-count={visible.length}>
      {visible.map((item, index) => {
        const isVideo = item.kind !== "photo";
        const href = item.videoUrl ?? item.url;
        return (
          <a
            key={item.id}
            className="media-cell"
            href={href}
            target="_blank"
            rel="noreferrer noopener"
            onClick={(event) => event.stopPropagation()}
            title={item.alt ?? (isVideo ? "Open video" : "Open image")}
          >
            <img
              src={item.url}
              alt={item.alt ?? (isVideo ? "Video preview" : "Post image")}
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
            {index === visible.length - 1 && extra > 0 ? (
              <span className="media-more">+{extra}</span>
            ) : null}
          </a>
        );
      })}
    </div>
  );
}
