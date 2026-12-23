import { type CSSProperties, type KeyboardEvent, useRef, useState } from "react";

import { useAppSelector, useController } from "@/components/AppContext";
import Icon from "@/components/Icon";
import type { MediaViewerState } from "@/lib/app-store";
import { feedImageUrl, formatDuration } from "@/lib/format";
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogTitle } from "@/ui/Dialog";

let lastMediaTrigger: HTMLElement | null = null;

/** Remember the thumbnail button that opened the viewer so focus returns there on close. */
export function rememberMediaTrigger(element: HTMLElement | null): void {
  lastMediaTrigger = element;
}

function getMediaTrigger(): HTMLElement | undefined {
  return lastMediaTrigger?.isConnected ? lastMediaTrigger : undefined;
}

function isInteractiveControl(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest("button, a[href], input, select, textarea, summary"));
}

function toggleVideoFullscreen(video: HTMLVideoElement): void {
  const root = video.getRootNode();
  const fullscreenElement =
    root instanceof ShadowRoot ? root.fullscreenElement : document.fullscreenElement;
  if (fullscreenElement) {
    void document.exitFullscreen?.();
    return;
  }
  void video.requestFullscreen?.();
}

function ViewerDialog({ viewer }: { viewer: MediaViewerState }) {
  const controller = useController();
  const { items, index } = viewer;
  const item = items[index] ?? items[0];
  const [zoomed, setZoomed] = useState(false);
  const [expandedAlt, setExpandedAlt] = useState(false);
  const [measured, setMeasured] = useState<Record<string, { w: number; h: number }>>({});
  const [failedVideoId, setFailedVideoId] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  if (!item) return null;

  const isVideo = item.kind !== "photo";
  const isGif = item.kind === "gif";
  const showVideo = isVideo && Boolean(item.videoUrl) && failedVideoId !== item.id;
  const videoUnavailable = isVideo && !showVideo;
  const hasMultiple = items.length > 1;
  const kindLabel = isGif ? "GIF" : isVideo ? "Video" : "Image";

  const dims =
    measured[item.id] ??
    (item.width && item.height && item.width > 0 && item.height > 0
      ? { w: item.width, h: item.height }
      : null);
  const ratio = dims && dims.h > 0 ? dims.w / dims.h : isVideo ? 16 / 9 : 3 / 2;
  const naturalWidth = dims?.w ?? 0;

  const viewportStyle = {
    "--media-ratio": `${ratio}`,
    "--media-natural-w": `${naturalWidth}`,
  } as CSSProperties;

  const goTo = (nextIndex: number) => {
    setZoomed(false);
    setExpandedAlt(false);
    controller.setMediaViewerIndex(nextIndex);
  };

  const step = (delta: number) => {
    if (!hasMultiple) return;
    goTo(index + delta);
  };

  const close = () => {
    controller.closeMediaViewer();
  };

  const onBackdropClick = (event: React.MouseEvent<HTMLElement>) => {
    if (event.target === event.currentTarget) close();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target;
    const onVideo = target instanceof HTMLVideoElement;

    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.stopPropagation();
      // Let native <video> handle left/right timeline seeking when focused.
      if (onVideo) return;
      if (hasMultiple) {
        event.preventDefault();
        step(event.key === "ArrowLeft" ? -1 : 1);
      }
      return;
    }

    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.stopPropagation();
      if (!isVideo) event.preventDefault();
      return;
    }

    if (event.key === " " && showVideo && !onVideo && !isInteractiveControl(target)) {
      const video = videoRef.current;
      if (video) {
        event.preventDefault();
        event.stopPropagation();
        if (video.paused) void video.play();
        else video.pause();
      }
      return;
    }

    const lower = event.key.toLowerCase();
    if (lower === "z" && !isVideo) {
      event.preventDefault();
      event.stopPropagation();
      setZoomed((value) => !value);
      return;
    }
    if (lower === "m" && showVideo) {
      const video = videoRef.current;
      if (video) {
        event.preventDefault();
        event.stopPropagation();
        video.muted = !video.muted;
      }
      return;
    }
    if (lower === "f" && showVideo) {
      const video = videoRef.current;
      if (video) {
        event.preventDefault();
        event.stopPropagation();
        toggleVideoFullscreen(video);
      }
      return;
    }

    if (event.key.length === 1 && event.key !== " ") {
      event.stopPropagation();
      if (!isVideo) event.preventDefault();
    }
  };

  const originalUrl = item.videoUrl ?? item.url;
  const dimsLabel = dims ? `${dims.w} × ${dims.h}` : null;
  const durationLabel = isVideo && item.durationMs ? formatDuration(item.durationMs) : null;

  return (
    <GlassDialog
      open
      onOpenChange={(open) => {
        if (!open) {
          controller.closeMediaViewer();
          const trigger = getMediaTrigger();
          lastMediaTrigger = null;
          if (trigger) {
            requestAnimationFrame(() => {
              if (trigger.isConnected) trigger.focus();
            });
          }
        }
      }}
    >
      <GlassDialogContent
        size="viewer"
        placement="center"
        initialFocus="content"
        finalFocus="none"
        onKeyDown={onKeyDown}
      >
        <div className="viewer">
          <header className="viewer-top">
            <div className="viewer-heading">
              <GlassDialogTitle className="viewer-title">{kindLabel}</GlassDialogTitle>
              {hasMultiple ? (
                <span className="viewer-meta" aria-label={`Item ${index + 1} of ${items.length}`}>
                  {index + 1} / {items.length}
                </span>
              ) : null}
              {dimsLabel ? <span className="viewer-meta viewer-meta-dims">{dimsLabel}</span> : null}
              {durationLabel ? <span className="viewer-meta">{durationLabel}</span> : null}
            </div>
            <div className="viewer-actions">
              {!isVideo ? (
                <button
                  type="button"
                  className="viewer-icon-btn"
                  aria-pressed={zoomed}
                  aria-label={zoomed ? "Fit image to screen" : "Zoom in"}
                  title={zoomed ? "Fit to screen (Z)" : "Zoom in (Z)"}
                  onClick={() => setZoomed((value) => !value)}
                >
                  <Icon name={zoomed ? "zoomOut" : "zoomIn"} size={17} />
                </button>
              ) : null}
              <a
                className="viewer-icon-btn"
                href={originalUrl}
                target="_blank"
                rel="noreferrer noopener"
                aria-label="Open original media in new tab"
                title="Open original"
              >
                <Icon name="arrowUpRight" size={17} />
              </a>
              <GlassDialogClose label="Close viewer" className="viewer-icon-btn">
                <Icon name="cancel" size={18} />
              </GlassDialogClose>
            </div>
          </header>

          <div className="viewer-stage" onClick={onBackdropClick}>
            {hasMultiple ? (
              <button
                type="button"
                className="viewer-nav-btn is-prev"
                onClick={() => step(-1)}
                aria-label="Previous item"
                title="Previous (←)"
              >
                <Icon name="arrowLeft" size={20} />
              </button>
            ) : null}

            <div
              className={`viewer-viewport ${zoomed && !isVideo ? "is-zoomed" : ""}`}
              style={viewportStyle}
              onClick={onBackdropClick}
            >
              {showVideo && item.videoUrl ? (
                <video
                  key={item.id}
                  ref={videoRef}
                  src={item.videoUrl}
                  poster={item.url}
                  controls
                  autoPlay
                  loop={isGif}
                  muted={isGif}
                  playsInline
                  preload="metadata"
                  className="viewer-media viewer-video"
                  onLoadedMetadata={(event) => {
                    const el = event.currentTarget;
                    if (el.videoWidth > 0 && el.videoHeight > 0) {
                      setMeasured((prev) => {
                        const current = prev[item.id];
                        if (current?.w === el.videoWidth && current?.h === el.videoHeight)
                          return prev;
                        return { ...prev, [item.id]: { w: el.videoWidth, h: el.videoHeight } };
                      });
                    }
                  }}
                  onError={() => setFailedVideoId(item.id)}
                />
              ) : (
                <div className="viewer-image-wrap" onClick={onBackdropClick}>
                  <img
                    key={item.id}
                    src={item.url}
                    alt={item.alt ?? (isVideo ? "Video poster" : "Post image")}
                    className={`viewer-media viewer-image ${zoomed && !isVideo ? "is-zoomed" : ""} ${isVideo ? "is-poster" : ""}`}
                    referrerPolicy="no-referrer"
                    onClick={
                      isVideo
                        ? undefined
                        : (event) => {
                            event.stopPropagation();
                            setZoomed((value) => !value);
                          }
                    }
                    onLoad={(event) => {
                      const el = event.currentTarget;
                      if (el.naturalWidth > 0 && el.naturalHeight > 0 && !dims) {
                        setMeasured((prev) => {
                          const current = prev[item.id];
                          if (current?.w === el.naturalWidth && current?.h === el.naturalHeight) {
                            return prev;
                          }
                          return {
                            ...prev,
                            [item.id]: { w: el.naturalWidth, h: el.naturalHeight },
                          };
                        });
                      }
                    }}
                  />
                  {videoUnavailable ? (
                    <p className="viewer-notice" role="status">
                      <Icon name="alert" size={14} />
                      <span>
                        {item.videoUrl
                          ? "Could not load this video. Try opening it directly."
                          : "Video file is unavailable in this archive entry."}
                      </span>
                    </p>
                  ) : null}
                </div>
              )}
            </div>

            {hasMultiple ? (
              <button
                type="button"
                className="viewer-nav-btn is-next"
                onClick={() => step(1)}
                aria-label="Next item"
                title="Next (→)"
              >
                <Icon name="arrowRight" size={20} />
              </button>
            ) : null}
          </div>

          {item.alt || hasMultiple ? (
            <footer className="viewer-foot" onClick={onBackdropClick}>
              {item.alt ? (
                <button
                  type="button"
                  className={`viewer-alt ${expandedAlt ? "is-expanded" : ""}`}
                  onClick={() => setExpandedAlt((value) => !value)}
                  title={expandedAlt ? "Collapse description" : "Expand description"}
                >
                  {item.alt}
                </button>
              ) : null}
              {hasMultiple ? (
                <div className="viewer-strip" role="tablist" aria-label="Post media items">
                  {items.map((thumb, thumbIndex) => {
                    const active = thumbIndex === index;
                    return (
                      <button
                        key={thumb.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        aria-label={`View item ${thumbIndex + 1} of ${items.length}`}
                        className={`viewer-thumb ${active ? "is-active" : ""}`}
                        onClick={() => goTo(thumbIndex)}
                      >
                        <img
                          src={feedImageUrl(thumb.url)}
                          alt=""
                          decoding="async"
                          referrerPolicy="no-referrer"
                        />
                        {thumb.kind !== "photo" ? (
                          <span className="viewer-thumb-play" aria-hidden="true">
                            <Icon name="play" size={10} />
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </footer>
          ) : null}
        </div>
      </GlassDialogContent>
    </GlassDialog>
  );
}

export default function MediaLightbox() {
  const viewer = useAppSelector((state) => state.mediaViewer);
  if (!viewer) return null;
  return <ViewerDialog viewer={viewer} />;
}
