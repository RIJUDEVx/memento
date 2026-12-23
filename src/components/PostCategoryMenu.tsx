import { PopoverClose, PopoverTitle } from "@ui-sdk/react/popover";
import { useCallback, useRef, useState } from "react";

import { useController } from "@/components/AppContext";
import Icon from "@/components/Icon";
import type { DerivedPost } from "@/lib/categorize";
import type { Category } from "@/lib/types";
import { GlassPopover, GlassPopoverContent, GlassPopoverTrigger } from "@/ui/Popover";

export default function PostCategoryMenu({
  derived,
  categories,
}: {
  derived: DerivedPost;
  categories: readonly Category[];
}) {
  const controller = useController();
  const [open, setOpen] = useState(false);
  const restoreFocusRef = useRef(false);

  const closedButtonRef = useCallback((node: HTMLButtonElement | null) => {
    if (!node || !restoreFocusRef.current) return;
    restoreFocusRef.current = false;
    node.focus();
  }, []);

  // Avoid mounting a UI SDK Popover primitive (store, listeners, effects,
  // microtasks) on every closed card in the virtualized feed.
  if (!open) {
    return (
      <button
        ref={closedButtonRef}
        type="button"
        className="ui-popover-trigger chip chip-add"
        aria-label="Categorize post"
        aria-haspopup="dialog"
        aria-expanded={false}
        onClick={(event) => {
          event.stopPropagation();
          setOpen(true);
        }}
      >
        <Icon name="plus" size={13} />
        <span>Category</span>
      </button>
    );
  }

  const { post } = derived;
  const assigned = new Set(derived.categories);
  const autoSet = new Set(derived.autoCategories);

  return (
    <GlassPopover
      open
      onOpenChange={(next) => {
        if (!next) {
          restoreFocusRef.current = true;
          setOpen(false);
        }
      }}
    >
      <GlassPopoverTrigger className="chip chip-add" aria-label="Categorize post">
        <Icon name="plus" size={13} />
        <span>Category</span>
      </GlassPopoverTrigger>
      <GlassPopoverContent className="cat-popover" side="bottom" align="start" sideOffset={6}>
        <PopoverTitle className="popover-title">Categorize post</PopoverTitle>
        <div className="cat-options">
          {categories.length === 0 ? (
            <p className="popover-empty">
              No categories yet. Create one and it can auto-sort posts by keyword, author or domain.
            </p>
          ) : (
            categories.map((category) => {
              const checked = assigned.has(category.id);
              const auto = autoSet.has(category.id);
              return (
                <label key={category.id} className="cat-option">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(event) =>
                      void controller.togglePostCategory(post.id, category.id, event.target.checked)
                    }
                  />
                  <span className="cat-dot" data-color={category.color} />
                  <span className="cat-option-name">{category.name}</span>
                  {auto ? (
                    <span
                      className="cat-auto"
                      title="Matched automatically by this category's rules"
                    >
                      auto
                    </span>
                  ) : null}
                </label>
              );
            })
          )}
        </div>
        <div className="popover-foot">
          <PopoverClose
            className="btn btn-ghost btn-sm popover-new"
            onClick={() => {
              restoreFocusRef.current = false;
              setOpen(false);
              controller.openCategoryDialog(null, post.id);
            }}
          >
            <Icon name="plus" size={13} /> New category
          </PopoverClose>
        </div>
      </GlassPopoverContent>
    </GlassPopover>
  );
}
