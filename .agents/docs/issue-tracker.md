# Issue tracker: GitHub

Issues and specs for this repo live as GitHub issues. Use the `gh` CLI for all
operations; this file records only repo-specific conventions.

## Conventions

- **Create an issue**: `gh issue create --title "..." --body "..."`. Use a heredoc for
  multi-line bodies.
- **Read an issue**: `gh issue view <number> --json number,title,body,labels,comments`.
- **List issues**: `gh issue list --state open --json number,title,body,labels,comments`.
- **Sub-issues**: `gh issue create --parent <parent> ...` or `gh issue edit <parent> --add-sub-issue <child>`.
  Without sub-issues, put `Part of #<parent>` at the top of the child body.
- **Comment**: `gh issue comment <number> --body "..."`.
- **Labels**: `gh issue edit <number> --add-label "..."` / `--remove-label "..."`.
- **Close**: `gh issue close <number> --comment "..."`.

Infer the repo from `git remote -v`; `gh` does this automatically inside a clone.

## Pull requests as a request surface

**PRs as a request surface: no.** Pull requests are delivery records, not feature
requests. Review them against the spec and coding standards.

GitHub shares one number space across issues and PRs, so a bare `#42` may be either:
resolve with `gh pr view 42` and fall back to `gh issue view 42`.

## Scope notes for Memento

- Issues should name the X page/URL path (`/i/history`, `/i/history/likes`) and browser
  version when relevant.
- Keep issues about observable archive/UI behaviour or the local data model, not
  speculative X API designs.
- Anything requiring a backend, account or telemetry is out of scope by product
  principle.
