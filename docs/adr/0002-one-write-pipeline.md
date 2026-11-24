# One write pipeline: writes through a table, reads stay direct

The operations layer's write path was dispatched by four hand-wired switches in `operations.ts` (parse, resolve, freshness, apply), each repeating the same per-kind wiring, while reads stayed direct calls. Writes flow through one pipeline — parse → resolve references → freshness → preflight → apply → result envelope — over one descriptor table, and that table is the only map from operation to kind (it absorbs `CREATE_KINDS` from ids.ts). Reads stay as direct calls. Career direction, the one record with a fixed id and no create or delete, gets its own small singleton slot beside the table rather than a table row. The payoff is locality — adding a kind is one descriptor edit and one map to update, not four switch edits — not deletion; line count stays roughly flat. Implementation: [99](https://github.com/simonteague6/Blueprint/issues/99), [100](https://github.com/simonteague6/Blueprint/issues/100).

**Considered options:**

- **Reads through the same table** — rejected: reads are already direct and low-risk; a read table is pure relocation and would collide with the declared-contract list plumbing.
- **Career direction stays inline in the dispatcher** — rejected: it keeps one special write arm that never fully goes away.
- **Keep `CREATE_KINDS` as a second op→kind map** — rejected: alongside the table it becomes a third copy of one small fact; a missed edit fails far from its cause.

Behaviour preservation is the safety proof: the domain suites pin ~83 exact error message strings, so byte-for-byte messages are a hard rule for every migration step. The write path must never be left half-migrated — two coexisting dispatch mechanisms is a worse shape than the four switches it replaces.
