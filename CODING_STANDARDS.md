# Coding standards

Judgement calls the linter cannot make, each anchored to the precedent that settled it. The binding sources below come first; where a rule here disagrees with one of them, the source wins.

## Binding sources

- **`GLOSSARY.md`** — every name and user-facing string uses this vocabulary; its avoid-terms are banned outright.
- **`docs/adr/0001-two-parallel-agent-surfaces.md`**, **`docs/adr/0002-one-write-pipeline.md`** — every write flows through the one pipeline, per-kind wiring lives in the kind's own module (never a new dispatch switch), and agent surfaces stay parallel to the UI.

## The HTTP seam

Validate every response envelope where it arrives, and surface the server's own refusal message. `src/ui/http.ts` is the precedent: `createApplyChanges` passes an `applied` envelope through and throws anything else with the server's message. Reads still go through `readJson<T>`, which blind-casts — treat any read path you touch the way `createApplyChanges` treats writes.

## UI stores

- One write helper per store owns the refusal tail and the post-write refresh (`requireToken` in `src/ui/commitments/commitments.ts`, `apply` in `src/ui/knowledge/topics.ts`); components call it, never re-implement it.
- Keep a stale-run guard on every load (`loadRun` in `src/ui/knowledge/topics.ts`): React StrictMode double-invokes effects, so a superseded load can still commit.
- Which reads a write must present is evidence for the write, gathered once in the module (`src/ui/knowledge/evidence.ts` mirrors the server's freshness rules); never inline token gathering in a component.

## Shared UI

Dates come from `src/ui/periods/dates.ts`, escape handling from `src/ui/useEscape.ts`, icons live directly in `src/ui/`. Before writing a second copy of anything shared, extract it into the existing home or create one.

## Tests

- Fakes honour the server contract: reads mint covering tokens, writes refuse with the real codes, revisions bump the way the server bumps them. `tests/fixtures/knowledge-client.ts` is the reference, and `tests/knowledge-fixture.test.ts` pins it.
- A new UI flow gets a browser test against the real backend and UI (`startBrowserApp` in `tests/browser/harness.ts`): component tests against fakes cannot see the token protocol.
- Component tests assert request shapes through the fake's `calls` and outcomes through the store state; never spy on fetch.
