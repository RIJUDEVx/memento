import { useMemo, useState } from "react";

import { useAppState, useController } from "@/components/AppContext";
import Icon from "@/components/Icon";
import type { CategoryDialogState } from "@/lib/app-store";
import {
  categoryMatches,
  cleanAuthorTerm,
  cleanDomainTerm,
  cleanList,
  hasRules,
  isPinnedCategory,
} from "@/lib/categorize";
import { type Category, CATEGORY_COLORS, type CategoryColor } from "@/lib/types";
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogTitle,
} from "@/ui/Dialog";

function splitTerms(value: string): string[] {
  return value
    .split(/[,\n]/)
    .map((term) => term.trim())
    .filter(Boolean);
}

function nextColor(count: number): CategoryColor {
  return CATEGORY_COLORS[count % CATEGORY_COLORS.length];
}

export default function CategoryDialog({ dialog }: { dialog: CategoryDialogState }) {
  const controller = useController();
  const { posts, categories } = useAppState();
  const editing = dialog.editing;
  const [name, setName] = useState(editing?.name ?? "");
  const [color, setColor] = useState<CategoryColor>(editing?.color ?? nextColor(categories.length));
  const [keywords, setKeywords] = useState(editing?.keywords.join(", ") ?? "");
  const [authors, setAuthors] = useState(
    editing?.authors.map((author) => `@${author.replace(/^@+/, "")}`).join(", ") ?? "",
  );
  const [domains, setDomains] = useState(editing?.domains.join(", ") ?? "");
  const [pinned, setPinned] = useState(editing ? isPinnedCategory(editing) : false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const draft: Category = useMemo(
    () => ({
      id: editing?.id ?? "draft",
      name: name.trim() || "Draft",
      color,
      keywords: cleanList(splitTerms(keywords)),
      authors: cleanList(splitTerms(authors).map(cleanAuthorTerm)),
      domains: cleanList(splitTerms(domains).map(cleanDomainTerm)),
      createdAt: editing?.createdAt ?? 0,
    }),
    [authors, color, domains, editing?.createdAt, editing?.id, keywords, name],
  );

  const matchCount = useMemo(() => {
    if (hasRules(draft)) return posts.filter((post) => categoryMatches(post, draft)).length;
    if (editing) return posts.filter((post) => post.manualCategories.includes(editing.id)).length;
    return 0;
  }, [draft, editing, posts]);

  const submit = () => {
    if (!name.trim()) return;
    void controller.saveCategory({
      name,
      color,
      pinned,
      keywords: splitTerms(keywords),
      authors: splitTerms(authors),
      domains: splitTerms(domains),
    });
  };

  return (
    <GlassDialog
      open
      onOpenChange={(open) => (open ? undefined : controller.closeCategoryDialog())}
    >
      <GlassDialogContent size="lg" placement="top">
        <form
          className="cat-form"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <div className="dialog-head">
            <div>
              <GlassDialogTitle>{editing ? "Edit category" : "New category"}</GlassDialogTitle>
              <GlassDialogDescription>
                Posts join automatically when a keyword, author or domain matches. You can also add
                or remove any post by hand.
              </GlassDialogDescription>
            </div>
            <GlassDialogClose label="Close dialog">
              <Icon name="cancel" size={16} />
            </GlassDialogClose>
          </div>

          <div className="dialog-body">
            <label className="field">
              <span className="field-label">Name</span>
              <input
                className="text-input"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="e.g. Design inspiration"
                maxLength={60}
                autoFocus
              />
            </label>

            <fieldset className="field color-field">
              <legend className="field-label">Color</legend>
              <div className="swatches">
                {CATEGORY_COLORS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    className={`swatch ${color === option ? "is-selected" : ""}`}
                    data-color={option}
                    aria-label={option}
                    aria-pressed={color === option}
                    onClick={() => setColor(option)}
                  />
                ))}
              </div>
            </fieldset>

            <label className="field pin-field">
              <input
                type="checkbox"
                checked={pinned}
                onChange={(event) => setPinned(event.target.checked)}
              />
              <span>
                <span className="field-label">Pin to Go-to</span>
                <span className="field-hint">
                  Shown first in the sidebar, above Basics, Apps and Topics.
                </span>
              </span>
            </label>

            <fieldset className="rules-fieldset">
              <legend>
                Auto-sort rules <span>optional</span>
              </legend>
              <label className="field">
                <span className="field-label">Keywords</span>
                <input
                  className="text-input"
                  value={keywords}
                  onChange={(event) => setKeywords(event.target.value)}
                  placeholder="design, typography, figma"
                />
                <span className="field-hint">Comma separated. Matches post and quoted text.</span>
              </label>
              <label className="field">
                <span className="field-label">Authors</span>
                <input
                  className="text-input"
                  value={authors}
                  onChange={(event) => setAuthors(event.target.value)}
                  placeholder="@rauchg, @pakocoursey"
                />
                <span className="field-hint">Handles of people whose posts belong here.</span>
              </label>
              <label className="field">
                <span className="field-label">Domains</span>
                <input
                  className="text-input"
                  value={domains}
                  onChange={(event) => setDomains(event.target.value)}
                  placeholder="github.com, figma.com"
                />
                <span className="field-hint">
                  Matches any link in the post, including subdomains.
                </span>
              </label>
            </fieldset>

            <p className="match-preview">
              {hasRules(draft) ? (
                <>
                  Matches <strong>{matchCount}</strong> of {posts.length} archived{" "}
                  {posts.length === 1 ? "post" : "posts"} right now.
                </>
              ) : editing ? (
                <>
                  No rules — posts join by hand. Currently assigned to <strong>{matchCount}</strong>{" "}
                  of {posts.length} archived {posts.length === 1 ? "post" : "posts"}.
                </>
              ) : (
                <>
                  No rules yet — add a keyword, author or domain to auto-sort, or assign posts by
                  hand with the Category button on each post.
                </>
              )}
            </p>
          </div>

          <footer className="dialog-foot">
            {editing ? (
              <button
                type="button"
                className={`btn btn-danger ${confirmDelete ? "is-confirming" : ""}`}
                onClick={() => {
                  if (confirmDelete) void controller.deleteCategory(editing.id);
                  else setConfirmDelete(true);
                }}
              >
                <Icon name="delete" size={14} />
                {confirmDelete ? "Confirm delete" : "Delete"}
              </button>
            ) : (
              <span />
            )}
            <div className="dialog-foot-right">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => controller.closeCategoryDialog()}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={!name.trim()}>
                {editing ? "Save category" : "Create category"}
              </button>
            </div>
          </footer>
        </form>
      </GlassDialogContent>
    </GlassDialog>
  );
}
