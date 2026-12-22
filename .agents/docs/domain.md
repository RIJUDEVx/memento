# Domain docs

How engineering skills consume this repo's domain documentation when exploring the codebase.

## Before exploring, read these

- **`GLOSSARY.md`** at the repo root — the vocabulary for Memento.
- **`.knowledge/adr/`** — decisions that shape the archive, bridge and storage.

If either is missing, proceed silently. Records are added when a decision is made.

## File structure

Memento is a single-context repo:

```
/
├── AGENTS.md
├── GLOSSARY.md
├── PRODUCT.md
├── DESIGN.md
├── FEATURES.md
├── .knowledge/adr/
└── src/
    ├── entrypoints/   ← WXT bridge, content, background, preview page
    ├── components/    ← React UI (shadow DOM)
    ├── ui/            ← UI SDK wrappers
    ├── lib/           ← parsing, categories, sync, storage, controller
    ├── preview/       ← synthetic demo data
    └── styles/        ← design tokens and shadow-DOM styles
```

## Use the glossary's vocabulary

When naming a domain concept (issue title, component, test, ADR), use the terms in
`GLOSSARY.md`: post, source, source state, removed, complete sync, archive, category,
rules, effective categories, manual categories, hidden categories, query, facet
counts, bridge, stream, descriptor, controller, store, backend, preview.

If the concept you need isn't in the glossary, either inventing language is the
signal to reconsider, or there is a real gap to add deliberately.

## Flag decision conflicts

If your change contradicts an ADR under `.knowledge/adr/`, say so explicitly instead
of silently overriding it.
