import { useCallback, useMemo, useRef, useState } from "react";

import { ControllerProvider, useAppSelector, useController } from "@/components/AppContext";
import BrandMark from "@/components/BrandMark";
import CategoryDialog from "@/components/CategoryDialog";
import Icon from "@/components/Icon";
import MediaLightbox from "@/components/MediaLightbox";
import PostList from "@/components/PostList";
import Sidebar from "@/components/Sidebar";
import Toast from "@/components/Toast";
import Toolbar from "@/components/Toolbar";
import { derivePosts, facetCounts, selectDerived } from "@/lib/categorize";
import type { ArchiveController } from "@/lib/controller";

function SyncStrip() {
  const progress = useAppSelector((state) => state.progress);
  if (!progress.running) return null;
  return (
    <div className="sync-strip" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span className="sync-strip-text">
        {progress.message ?? "Syncing…"}
        {progress.page > 0
          ? ` · page ${progress.page} · ${progress.found} ${progress.found === 1 ? "post" : "posts"} found`
          : ""}
      </span>
      <span className="sync-bar" aria-hidden="true">
        <span className="sync-bar-fill" />
      </span>
    </div>
  );
}

function Shell() {
  const controller = useController();
  const state = useAppSelector(
    (s) => ({
      ready: s.ready,
      loadError: s.loadError,
      posts: s.posts,
      categories: s.categories,
      query: s.query,
      syncMeta: s.syncMeta,
      progress: s.progress,
      dialog: s.dialog,
    }),
    (a, b) =>
      a.ready === b.ready &&
      a.loadError === b.loadError &&
      a.posts === b.posts &&
      a.categories === b.categories &&
      a.query === b.query &&
      a.syncMeta === b.syncMeta &&
      a.progress === b.progress &&
      a.dialog === b.dialog,
  );
  const [feedScrollElement, setFeedScrollElement] = useState<HTMLDivElement | null>(null);
  const [scrollAffordance, setScrollAffordance] = useState({ up: false, down: false });
  const feedKey = `${state.query.category}|${state.query.search}|${state.query.author}|${state.query.media}|${state.query.removedOnly}|${state.query.sort}`;
  const prevFeedKeyRef = useRef(feedKey);
  // Callback identity changes with feedKey, so React re-runs it on filter
  // changes; reset scroll there instead of remounting the scroll element
  // (which would discard the virtualizer measurement cache).
  const feedScrollCallback = useCallback(
    (node: HTMLDivElement | null) => {
      // Identity changes call this with null (or cleanup) before re-attaching
      // the same node; ignoring null avoids detaching the virtualizer, which
      // would resurrect the previous scroll offset.
      if (!node) return;
      setFeedScrollElement((current) => (current === node ? current : node));
      if (prevFeedKeyRef.current !== feedKey) {
        prevFeedKeyRef.current = feedKey;
        node.scrollTop = 0;
      }
      let rafId = 0;
      const updateAffordance = () => {
        rafId = 0;
        const next = {
          up: node.scrollTop > 600,
          down: node.scrollTop < node.scrollHeight - node.clientHeight - 600,
        };
        setScrollAffordance((current) =>
          current.up === next.up && current.down === next.down ? current : next,
        );
      };
      // Coalesce scroll-driven layout reads into rAF so we do not force
      // synchronous layout right after virtualizer style writes.
      const onScroll = () => {
        if (rafId !== 0) return;
        rafId = requestAnimationFrame(updateAffordance);
      };
      updateAffordance();
      node.addEventListener("scroll", onScroll, { passive: true });
      return () => {
        node.removeEventListener("scroll", onScroll);
        if (rafId !== 0) cancelAnimationFrame(rafId);
      };
    },
    [feedKey],
  );
  const scrollFeedToTop = () => {
    const el = feedScrollElement;
    if (!el) return;
    el.scrollTo({ top: 0, behavior: el.scrollTop > 4000 ? "auto" : "smooth" });
  };
  const scrollFeedToBottom = () => {
    const el = feedScrollElement;
    if (!el) return;
    // Virtualized heights settle over a few frames as end rows measure, so
    // re-pin until scrollHeight stabilizes (capped at 14 frames).
    let attempts = 0;
    let stable = 0;
    let lastHeight = -1;
    const pin = () => {
      const height = el.scrollHeight;
      el.scrollTop = height;
      attempts += 1;
      if (height === lastHeight) stable += 1;
      else stable = 0;
      lastHeight = height;
      if (stable < 2 && attempts < 14) requestAnimationFrame(pin);
    };
    pin();
  };
  const derived = useMemo(
    () => derivePosts(state.posts, state.categories),
    [state.posts, state.categories],
  );
  const visible = useMemo(() => selectDerived(derived, state.query), [derived, state.query]);
  const facets = useMemo(() => facetCounts(derived, state.query), [derived, state.query]);

  if (!state.ready) {
    return (
      <div className="memento-root boot" tabIndex={-1}>
        <div className="boot-card">
          <BrandMark size={44} />
          <p>Opening your archive…</p>
        </div>
      </div>
    );
  }

  if (state.loadError) {
    return (
      <div className="memento-root boot" tabIndex={-1}>
        <div className="boot-card">
          <BrandMark size={44} />
          <h2>Could not open the archive</h2>
          <p>{state.loadError}</p>
          <button type="button" className="btn btn-primary" onClick={() => void controller.init()}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="memento-root" tabIndex={-1}>
      <Sidebar
        facets={facets}
        query={state.query}
        postCount={state.posts.length}
        categories={state.categories}
        syncMeta={state.syncMeta}
        progress={state.progress}
      />
      <div className="workspace">
        <div className="top-area">
          <Toolbar facets={facets} visible={visible} />
          <SyncStrip />
        </div>
        <div className="feed-scroll" ref={feedScrollCallback}>
          <PostList
            visible={visible}
            categories={state.categories}
            scrollElement={feedScrollElement}
            resetKey={feedKey}
          />
        </div>
        {scrollAffordance.up || scrollAffordance.down ? (
          <div className="scroll-fabs" aria-label="Scroll shortcuts">
            {scrollAffordance.up ? (
              <button
                type="button"
                className="scroll-fab"
                onClick={scrollFeedToTop}
                aria-label="Scroll to top"
                title="Scroll to top"
              >
                <Icon name="arrowUp" size={18} />
              </button>
            ) : null}
            {scrollAffordance.down ? (
              <button
                type="button"
                className="scroll-fab"
                onClick={scrollFeedToBottom}
                aria-label="Scroll to bottom"
                title="Scroll to bottom"
              >
                <Icon name="arrowDown" size={18} />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      {state.dialog ? (
        <CategoryDialog
          key={state.dialog.editing?.id ?? `new-${state.dialog.attachToPostId ?? ""}`}
          dialog={state.dialog}
        />
      ) : null}
      <MediaLightbox />
      <Toast />
    </div>
  );
}

export default function App({ controller }: { controller: ArchiveController }) {
  return (
    <ControllerProvider controller={controller}>
      <Shell />
    </ControllerProvider>
  );
}
