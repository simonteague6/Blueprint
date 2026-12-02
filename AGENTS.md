## Development

Run checks through the package scripts or `npx vp` so they use the repo's pinned Vite+ (`npm run check`, `npm test`, `npm run build`). A globally installed `vp` may be a different version.

A new worktree has no `node_modules`: run `npm install` in it, or symlink the main checkout's (`ln -s ~/Projects/Blueprint/node_modules <worktree>/node_modules`), before running any script.

## Agent skills

### Issue tracker

Issues and specs live in GitHub Issues; use the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Use the default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Research

Research goes in `docs/research/`.

### Domain docs

Use the single-context layout: root `GLOSSARY.md` and `docs/adr/`. See `docs/agents/domain.md`.
