# Roadmap overlap prototype: design notes

Throwaway, in-memory prototype for issue #9. Branch `prototype/roadmap-overlap`, based on `prototype/synthesis`. Variant A is the approved look.

## Run

```sh
cd prototypes/synthesis
npm ci
npm run dev:overlap
# http://127.0.0.1:4340/?view=roadmap
```

For a static review server: `npm run build && npm run preview:overlap`. `npm run dev` still serves the original synthesis on 4329. `npm run build` is the build check.

## What is approved and kept

- The dark blueprint variant A, the inline tab nav, and the five views.
- Roadmap Periods columns and the toolbar: Periods / University projection, and Hide university courses.
- Home Current Focus: period header, timeline strip, active commitments only, notices as passive counts.
- University projection grouped by ordinary periods, with per-period credit totals.
- The existing fixtures. UTSA codes and credits are sample data, not verified.

## What this prototype proposes

| Proposal | Why it is here |
|---|---|
| Window = **all current periods + next two future periods** | The original picked one current period. With November nested in Fall, that silently drops one. The rule is labelled in the Roadmap timeline. |
| Timeline bars pack into **lanes** when periods overlap | Keeps dates true and labels legible without nesting or merging columns. `Nov` takes lane 2 under Fall; Winter and Spring stay in lane 1. |
| A timeline on Roadmap as well as Home | The board's columns alone imply sequence, not containment. The Roadmap strip shows the same dates above the columns. |
| Every placement shows the same card, with a "Same commitment · also in …" line | The columns remain placement lists. The repeated card is one record, not a duplicate. Selecting it outlines every appearance. |
| Multiple current periods stack in the Home header | `Fall 2026` and `also current November 2026`, each with its own days-left count. No first-current shortcut. |
| Current marks (`Current`) on every current column and projection column | Both current periods are obvious, including in the projection. |
| Notices can duplicate across overlapping current placements | A planned shared card produces a notice in each current period it occupies. This is surfaced in "What changed" so it can be reviewed, not treated as settled. |
| University projection counts per-period placements and a unique grand total | `CS 2124` shows 3 cr in Fall and 3 cr in November; the grand total counts the record once. The rule is stated above the projection. |
| Hide university courses is view-only | The inline note and "What changed" say records, placements, and projection are unchanged. Empty visible columns remain and read "Nothing placed". |

## Prototype-only control panel

At the top of every view, separated by a dashed border and titled **Prototype controls**:

- **Scenario**: No overlap / Overlap. Overlap adds November 2026 and shared Fall + November placements; No overlap is the original end-to-end periods.
- **Date**: Before (15 Oct), During (19 Nov), After (5 Dec), Gap (18 Aug, no current period).
- **Reset**: restores the current scenario at 19 Nov, clears selection and hide state.
- **What changed**: a concrete summary after every scenario, date, selection, state, placement, hide, or reset action.
- **State**: selected commitment id/state/placements, current periods, visible periods, view, and missing-period warnings.
- **Hint**: cards and projection rows open the editor.

## Guided review (3 steps)

1. **See the overlap.** Roadmap → Periods, Overlap, During. Fall and November both have `Current`; the timeline puts November on lane 2. Click **Data Structures**. Both cards outline; the editor says 2 placements. Click **Club record-store app** to see 3.
2. **Change one shared record.** In the editor, uncheck and re-check **November 2026**. Watch the November column, the Fall card's "also in" line, Home, and University projection change. With `CS 2124` in both periods, the projection note explains per-period credits vs the unique grand total.
3. **Separate state from view.** Set the selected card to **Planned**. It leaves Current Focus and notices appear in both current periods. Toggle **Hide university courses**: only Periods changes, with a note; projection still lists the courses. Try **No overlap**, **After**, and **Gap** to see one current period, an ended November, and no current period.

## Interaction checks run

- Build: `npm run build` passes.
- Scenario switch: Overlap ↔ No overlap; November and shared placements added/removed; current/visible summary updates.
- Dates: Before (one current), During (two current), After (November ended, no notices, column leaves), Gap (no current; Home header and Focus still render).
- Selection: both Data Structures cards highlight; editor shows state and 2 placements; Club shows 3. Selecting a projection row opens the same editor and highlights both projection rows.
- Placement: unchecking November removes the card from the November column and projection; re-checking restores it everywhere.
- State: Active → Planned removes the card from Current Focus and creates notices in Fall and November; Start clears them and returns it to Focus.
- University projection: 5 periods with `CS 2124` in Fall + November; per-period totals 12 + 3 + 9 + 9 + 9; grand total 39 unique credits. Note states the rule.
- Hide university courses: hides 8 courses in the visible Periods columns at 19 Nov; projection still lists them; inline note and "What changed" say view-only.
- Reset: restores Overlap / 19 Nov, clears selection and hide.
- Narrow layout: checked at 1200 and 900 px in headless Chromium. The 760 px stacked layout and bottom-sheet editor were not exercised.

## Open questions for Simon

- Is repeating the card in every placement the right representation, or should one column own the full card and the others show a compact reference?
- Should the overlap timeline live on Roadmap, Home only, or both?
- When several periods are current, should one planned shared commitment create one notice or a notice per current period? The prototype shows one per period.
- Is "all current + next two future" the right window, and should Home use the same rule?
- If hiding university courses empties a period, keep the empty column (current) or hide the period?
- Projection credits: per-period totals include each placement, grand total counts each course once. Is that the intended rule? Credits, prerequisites, and provenance are not decided here.
