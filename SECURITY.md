# Security policy

Memento runs only in your browser. It has no backend, analytics or data collection,
does not store credentials, and sends nothing anywhere except read-only History
requests to X made with the session you already have on x.com.

## Supported versions

The latest tagged release and the `main` branch receive fixes.

| Version        | Supported          |
| -------------- | ------------------ |
| Latest release | Yes                |
| Older releases | No — please update |

## Reporting a vulnerability

Please report privately through GitHub's **Security → Report a vulnerability** on this
repository. Include reproduction steps and the affected version or commit.

Do not open a public issue for a security problem. You should receive an
acknowledgement within a few days. Once a fix is available we will coordinate disclosure
and credit you if you want it.

## Out of scope

- Issues with X itself or with a site a post links to.
- Reports that require access to someone else's private X content or cookies.
- Cosmetic issues without a security impact — those belong in a normal issue.

## Scope notes for reviewers

- `bridge.content.ts` runs in the page's MAIN world by design. It may only fetch the
  two allowed GraphQL operations on `api.x.com` and the two History HTML routes on the
  current origin. Message inputs are validated in `src/lib/bridge.ts`.
- Runtime messages are validated by `isArchiveRequest` in `src/lib/archive-service.ts`.
- Post content is rendered as React text; no post HTML is injected.
- Archived data stays in extension-origin IndexedDB and `chrome.storage.local`.
