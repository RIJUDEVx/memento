# Contributing to Memento

A short path from a clone to a pull request. Coding rules are in
[CODING_STANDARDS.md](./CODING_STANDARDS.md); build and packaging details are in
[OPERATIONS.md](./OPERATIONS.md).

## 1. Install and build

```bash
pnpm install
bun run build
```

Dependencies are installed with pnpm; every other command uses Bun (`mise.toml`).

## 2. Load the extension

1. Open `chrome://extensions` and enable **Developer mode**.
2. Choose **Load unpacked** and select `.output/chrome-mv3`.
3. Open `x.com/i/history` in a tab where you are signed in to X.

`bun run dev` starts WXT in watch mode and rebuilds `.output/chrome-mv3`; use the reload
button on the extension card in `chrome://extensions` to pick up changes. For UI work
without an X session, open `chrome-extension://<extension-id>/preview.html` (synthetic
demo data, with `?empty=1` for the onboarding state).

## 3. Make changes

- Keep a pull request scoped to one feature or fix.
- Follow [CODING_STANDARDS.md](./CODING_STANDARDS.md): strict TypeScript, no direct
  `useEffect`, pure logic in `src/lib/`, UI SDK for dialogs/popovers, Shadow DOM styles
  via tokens.
- Add or update unit tests in `tests/` when parsing, categorization, sync, merge or
  controller behaviour changes. Tests use `bun:test`.
- Do not add network endpoints, credentials storage, telemetry or HTML injection. See
  [AGENTS.md](./AGENTS.md) for the exact X endpoints and message rules.

## 4. Verify

```bash
bun run check        # lint + format check + typecheck
bun test             # unit tests
bun run build        # production build -> .output/chrome-mv3
```

Run all three before opening a pull request. The pre-commit hook formats staged files
and lints, but it does not replace the full check.

For UI changes, also look at the change in a browser (preview harness or real History
page) and include a screenshot in the pull request.

## 5. Open the pull request

Use the repository template. Describe what changed, why, how you verified it, and
confirm the privacy/scope checklist. Link related issues.

## Keep the docs in sync

If a change alters commands, permissions, storage, the bridge protocol, network
behaviour or the UI contract, update the matching doc in the same pull request:
`README.md`, `PRODUCT.md`, `DESIGN.md`, `FEATURES.md`, `GLOSSARY.md`,
`CODING_STANDARDS.md`, `OPERATIONS.md`, `AGENTS.md` or the relevant ADR under
`.knowledge/adr/`.

## A note on `.agents/`

`.agents/` contains agent-facing repo documentation (domain notes, issue tracker and
triage conventions). It is excluded from `bun fmt` and `oxlint`; change it only when you
mean to change agent guidance.
