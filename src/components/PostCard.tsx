import { useCallback, useRef } from "react";

import { useAppState, useController } from "@/components/AppContext";
import Icon from "@/components/Icon";
import MediaGrid from "@/components/MediaGrid";
import PostCategoryMenu from "@/components/PostCategoryMenu";
import RichText from "@/components/RichText";
import { type DerivedPost, isRemoved } from "@/lib/categorize";
import {
  formatCompact,
  formatFullDate,
  formatPostTime,
  toIsoDate,
  xPostUrl,
  xProfileUrl,
} from "@/lib/format";
import { type MediaItem, type QuotedPost, SOURCE_IDS, type SourceId } from "@/lib/types";

function stop(event: { stopPropagation(): void }): void {
  event.stopPropagation();
}

/** Clicks that start on a control or inside the category popover belong to it. */
function isOwnControl(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      "button, a[href], input, label, select, textarea, summary, .ui-popover, .cat-popover, [data-slot='popover-content']",
    ),
  );
}

function QuotedCard({ quoted }: { quoted: QuotedPost }) {
  return (
    <div className="quoted-card">
      <div className="quoted-head">
        <a
          className="quoted-avatar"
          href={xProfileUrl(quoted.author.handle)}
          target="_blank"
          rel="noreferrer noopener"
          onClick={stop}
        >
          {quoted.author.avatarUrl ? (
            <img src={quoted.author.avatarUrl} alt="" loading="lazy" referrerPolicy="no-referrer" />
          ) : (
            <span>{quoted.author.name.slice(0, 1)}</span>
          )}
        </a>
        <a
          className="quoted-name"
          href={xProfileUrl(quoted.author.handle)}
          target="_blank"
          rel="noreferrer noopener"
          onClick={stop}
        >
          {quoted.author.name}
        </a>
        {quoted.author.verified ? (
          <span className="verified" title="Verified">
            <Icon name="verified" size={13} />
          </span>
        ) : null}
        <span className="author-handle">@{quoted.author.handle}</span>
        <span className="dot-sep">·</span>
        <span className="quoted-time" title={formatFullDate(quoted.createdAt)}>
          {formatPostTime(quoted.createdAt)}
        </span>
      </div>
      {quoted.text ? (
        <div className="quoted-text">
          <RichText text={quoted.text} />
        </div>
      ) : null}
      <QuotedMedia media={quoted.media} />
    </div>
  );
}

function QuotedMedia({ media }: { media: MediaItem[] }) {
  if (media.length === 0) return null;
  return <MediaGrid media={media} compact />;
}

function sourceLabel(source: SourceId): string {
  return source === "bookmarks" ? "Bookmarked" : "Liked";
}

function sourceIcon(source: SourceId): "bookmark" | "heart" {
  return source === "bookmarks" ? "bookmark" : "heart";
}

export default function PostCard({
  derived,
  selected,
}: {
  derived: DerivedPost;
  selected: boolean;
}) {
  const controller = useController();
  const { categories } = useAppState();
  const { post } = derived;
  const assigned = categories.filter((category) => derived.categories.includes(category.id));
  const removed = isRemoved(post);
  const lastScrolled = useRef<string | null>(null);

  const cardRef = useCallback(
    (node: HTMLElement | null) => {
      if (!node) return;
      if (selected && lastScrolled.current !== post.id) {
        lastScrolled.current = post.id;
        node.scrollIntoView({ block: "nearest" });
      }
      if (!selected && lastScrolled.current === post.id) lastScrolled.current = null;
    },
    [post.id, selected],
  );

  return (
    <article
      ref={cardRef}
      className={`post-card ${selected ? "is-selected" : ""}`}
      aria-label={`Post by ${post.author.name}`}
      onClick={(event) => {
        if (isOwnControl(event.target)) return;
        controller.selectPost(selected ? null : post.id);
      }}
      onDoubleClick={(event) => {
        if (isOwnControl(event.target)) return;
        window.open(xPostUrl(post.author.handle, post.id), "_blank", "noopener,noreferrer");
      }}
    >
      <header className="post-head">
        <a
          className="avatar"
          href={xProfileUrl(post.author.handle)}
          target="_blank"
          rel="noreferrer noopener"
          onClick={stop}
        >
          {post.author.avatarUrl ? (
            <img src={post.author.avatarUrl} alt="" loading="lazy" referrerPolicy="no-referrer" />
          ) : (
            <span className="avatar-fallback">{post.author.name.slice(0, 1)}</span>
          )}
        </a>
        <div className="post-head-main">
          <div className="post-author-line">
            <a
              className="author-name"
              href={xProfileUrl(post.author.handle)}
              target="_blank"
              rel="noreferrer noopener"
              onClick={stop}
            >
              {post.author.name}
            </a>
            {post.author.verified ? (
              <span className="verified" title="Verified">
                <Icon name="verified" size={14} />
              </span>
            ) : null}
            <span className="author-handle">@{post.author.handle}</span>
            <span className="dot-sep">·</span>
            <time dateTime={toIsoDate(post.createdAt)} title={formatFullDate(post.createdAt)}>
              {formatPostTime(post.createdAt)}
            </time>
          </div>
          <div className="post-meta-line">
            {SOURCE_IDS.map((source) => {
              const state = post.sources[source];
              if (!state) return null;
              const gone = state.removedAt !== null;
              return (
                <span
                  key={source}
                  className={`source-pill ${gone ? "is-removed" : ""}`}
                  title={
                    gone
                      ? `No longer in ${source === "bookmarks" ? "Bookmarks" : "Likes"}`
                      : `Saved from ${source === "bookmarks" ? "Bookmarks" : "Likes"}`
                  }
                >
                  <Icon name={sourceIcon(source)} size={12} />
                  <span>{sourceLabel(source)}</span>
                  {gone ? <span className="source-gone">removed</span> : null}
                </span>
              );
            })}
            {removed ? <span className="removed-pill">No longer on your History</span> : null}
          </div>
        </div>
        <a
          className="icon-button"
          href={xPostUrl(post.author.handle, post.id)}
          target="_blank"
          rel="noreferrer noopener"
          title="Open on X"
          aria-label="Open on X"
          onClick={stop}
        >
          <Icon name="arrowUpRight" size={16} />
        </a>
      </header>

      {post.text ? (
        <div className="post-text">
          <RichText text={post.text} />
        </div>
      ) : null}

      {post.quoted ? <QuotedCard quoted={post.quoted} /> : null}

      <MediaGrid media={post.media} />

      {post.links.length > 0 ? (
        <div className="post-links">
          {post.links.slice(0, 3).map((link) => (
            <a
              key={link.url}
              className="link-card"
              href={link.url}
              target="_blank"
              rel="noreferrer noopener"
              onClick={stop}
            >
              <Icon name="link" size={13} />
              <span>{link.display.replace(/\/$/, "")}</span>
            </a>
          ))}
          {post.links.length > 3 ? (
            <span className="more-links">+{post.links.length - 3}</span>
          ) : null}
        </div>
      ) : null}

      <footer className="post-foot">
        <div className="post-chips">
          {assigned.map((category) => (
            <span key={category.id} className="cat-chip" data-color={category.color}>
              <span className="cat-dot" data-color={category.color} />
              <span>{category.name}</span>
              <button
                type="button"
                className="chip-remove"
                aria-label={`Remove from ${category.name}`}
                title={`Remove from ${category.name}`}
                onClick={(event) => {
                  stop(event);
                  void controller.togglePostCategory(post.id, category.id, false);
                }}
              >
                <Icon name="cancel" size={11} />
              </button>
            </span>
          ))}
          <PostCategoryMenu derived={derived} />
        </div>
        <div className="post-foot-right">
          {post.metrics ? (
            <div className="metrics" aria-label="Engagement when archived">
              <span title={`${post.metrics.replies} replies`}>
                <Icon name="comment" size={13} />
                {formatCompact(post.metrics.replies)}
              </span>
              <span title={`${post.metrics.reposts} reposts`}>
                <Icon name="repeat" size={13} />
                {formatCompact(post.metrics.reposts)}
              </span>
              <span title={`${post.metrics.likes} likes`}>
                <Icon name="heart" size={13} />
                {formatCompact(post.metrics.likes)}
              </span>
            </div>
          ) : null}
          <a
            className="open-link"
            href={xPostUrl(post.author.handle, post.id)}
            target="_blank"
            rel="noreferrer noopener"
            onClick={stop}
          >
            Open on X <Icon name="arrowUpRight" size={12} />
          </a>
        </div>
      </footer>
    </article>
  );
}
