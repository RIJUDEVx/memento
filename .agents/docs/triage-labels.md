# Triage labels

This repo uses one category role and one state role for every triaged issue. No
project board integration; labels are the source of truth.

## Category roles

| Category | Meaning |
| --- | --- |
| `bug` | Existing behaviour is incorrect or harmful (e.g. a post disappears or sync marks wrong items removed) |
| `enhancement` | New capability or bounded internal work |

Use a single category label per issue.

## State roles

| State label | Meaning |
| --- | --- |
| `needs-triage` | Maintainer evaluation required |
| `needs-info` | Waiting for reporter information (URL, browser version, screenshot, console error) |
| `ready-for-agent` | Fully specified and suitable for an agent |
| `ready-for-human` | Requires human judgment or manual X-session verification |
| `wontfix` | Will not be actioned |

## Invariants

- Every triaged issue has exactly one category label and one state label.
- `needs-triage` and `needs-info` are intake states; replace them when triage finishes.
- `ready-for-agent` and `ready-for-human` describe execution mode, not delivery status.
- `wontfix` closes the issue with GitHub's `not planned` reason.
- Internal pull requests are delivery records, not triage requests. Keep
  `PRs as a request surface: no` in `.agents/docs/issue-tracker.md`.

Apply these labels manually with the `gh` CLI.
