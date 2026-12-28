import { memo, useState } from "react";

import { useController } from "@/components/AppContext";
import ExpandableText from "@/components/ExpandableText";
import Icon from "@/components/Icon";
import MediaGrid from "@/components/MediaGrid";
import PostCategoryMenu from "@/components/PostCategoryMenu";
import { type DerivedPost, isRemoved } from "@/lib/categorize";
import {
  formatCompact,
  formatFullDate,
  formatPostTime,
  toIsoDate,
  xPostUrl,
  xProfileUrl,
} from "@/lib/format";
import {
  type Category,
  type MediaItem,
  type QuotedPost,
  SOURCE_IDS,
  type SourceId,
} from "@/lib/types";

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

function QuotedCard({
  quoted,
  highlightRegex,
}: {
  quoted: QuotedPost;
  highlightRegex: RegExp | null;
}) {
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
            <img
              src={quoted.author.avatarUrl}
              alt=""
              width={20}
              height={20}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
            />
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
          <span className="verified" title="Verified" role="img" aria-label="Verified account">
            <Icon name="verified" size={13} />
          </span>
        ) : null}
        <span className="author-handle">@{quoted.author.handle}</span>
        <span className="dot-sep">·</span>
        <a
          className="quoted-time"
          href={xPostUrl(quoted.author.handle, quoted.id)}
          target="_blank"
          rel="noreferrer noopener"
          title={`${formatFullDate(quoted.createdAt)} · Open quoted post`}
          onClick={stop}
        >
          <time dateTime={toIsoDate(quoted.createdAt)}>{formatPostTime(quoted.createdAt)}</time>
        </a>
      </div>
      {quoted.text ? (
        <ExpandableText
          text={quoted.text}
          compact
          className="quoted-text"
          highlightRegex={highlightRegex}
        />
      ) : null}
      <QuotedMedia media={quoted.media} />
    </div>
  );
}

function QuotedMedia({ media }: { media: MediaItem[] }) {
  if (media.length === 0) return null;
  return <MediaGrid media={media} compact />;
}

function sourceLabel(_source: SourceId): string {
  return "Bookmarked";
}

function sourceIcon(_source: SourceId): "bookmark" {
  return "bookmark";
}

function PostCard({
  derived,
  categories,
  categoriesById,
  selected,
  highlightRegex = null,
}: {
  derived: DerivedPost;
  categories: readonly Category[];
  categoriesById: ReadonlyMap<string, Category>;
  selected: boolean;
  highlightRegex?: RegExp | null;
}) {
  const controller = useController();
  const { post } = derived;
  const [showAllLinks, setShowAllLinks] = useState(false);
  const assigned: Category[] = [];
  for (const id of derived.categories) {
    const category = categoriesById.get(id);
    if (category) assigned.push(category);
  }
  const removed = isRemoved(post);

  return (
    <article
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
            <img
              src={post.author.avatarUrl}
              alt=""
              width={38}
              height={38}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
            />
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
              <span className="verified" title="Verified" role="img" aria-label="Verified account">
                <Icon name="verified" size={14} />
              </span>
            ) : null}
            <button
              type="button"
              className="author-handle author-filter"
              title={`Show posts from @${post.author.handle}`}
              onClick={(event) => {
                stop(event);
                controller.setQuery({ author: post.author.handle });
              }}
            >
              @{post.author.handle}
            </button>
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
                  title={gone ? "No longer in your Bookmarks" : "Saved from your Bookmarks"}
                >
                  <Icon name={sourceIcon(source)} size={12} />
                  <span>{sourceLabel(source)}</span>
                  {gone ? <span className="source-gone">removed</span> : null}
                </span>
              );
            })}
            {removed ? <span className="removed-pill">No longer in your Bookmarks</span> : null}
          </div>
        </div>
        <button
          type="button"
          className="icon-button"
          title="Copy link"
          aria-label="Copy link"
          onClick={(event) => {
            stop(event);
            void controller.copyLink(xPostUrl(post.author.handle, post.id));
          }}
        >
          <Icon name="link" size={16} />
        </button>
      </header>

      {post.text ? (
        <ExpandableText
          text={post.text}
          className="post-text"
          lang={post.lang}
          highlightRegex={highlightRegex}
        />
      ) : null}

      {post.quoted ? <QuotedCard quoted={post.quoted} highlightRegex={highlightRegex} /> : null}

      <MediaGrid media={post.media} />

      {post.links.length > 0 ? (
        <div className="post-links">
          {(showAllLinks ? post.links : post.links.slice(0, 3)).map((link) => (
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
            <button
              type="button"
              className="more-links"
              aria-expanded={showAllLinks}
              onClick={(event) => {
                stop(event);
                setShowAllLinks((value) => !value);
              }}
            >
              {showAllLinks ? "Show less" : `+${post.links.length - 3} more`}
            </button>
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
          <PostCategoryMenu derived={derived} categories={categories} />
        </div>
        <div className="post-foot-right">
          {post.metrics ? (
            <div className="metrics" aria-label="Engagement when archived">
              <span
                title={`${post.metrics.replies} replies`}
                aria-label={`${post.metrics.replies} replies`}
              >
                <Icon name="comment" size={13} />
                {formatCompact(post.metrics.replies)}
              </span>
              <span
                title={`${post.metrics.reposts} reposts`}
                aria-label={`${post.metrics.reposts} reposts`}
              >
                <Icon name="repeat" size={13} />
                {formatCompact(post.metrics.reposts)}
              </span>
              <span
                title={`${post.metrics.likes} likes`}
                aria-label={`${post.metrics.likes} likes`}
              >
                <Icon name="heart" size={13} />
                {formatCompact(post.metrics.likes)}
              </span>
              <span
                title={`${post.metrics.bookmarks} bookmarks`}
                aria-label={`${post.metrics.bookmarks} bookmarks`}
              >
                <Icon name="bookmark" size={13} />
                {formatCompact(post.metrics.bookmarks)}
              </span>
              {post.metrics.views ? (
                <span
                  title={`${post.metrics.views} views`}
                  aria-label={`${post.metrics.views} views`}
                >
                  <Icon name="eye" size={13} />
                  {formatCompact(post.metrics.views)}
                </span>
              ) : null}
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

export default memo(PostCard);
