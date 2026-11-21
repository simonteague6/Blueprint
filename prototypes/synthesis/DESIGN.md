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

- Dark blueprint variant A, inline tab nav, five views.
- Roadmap Periods columns and toolbar: Periods / University projection, Hide university courses.
- Home Current Focus: period header, timeline, active commitments only, passive notice counts.
- University projection grouped by ordinary periods, with per-period credit totals.
- Commitment states are settled: **planned, active, paused, completed, dropped**. Every transition is allowed and does not depend on period placement.
- The commitment pop-up is compact by default. State is changed directly; all other core editing is behind a small pencil.
- Existing fixtures. UTSA codes and credits are sample data, not verified.

## Accepted review in this iteration

- **Compact default pop-up.** Title, course code, workload, state and credits stay visible. Selected period names are read-only text, not a checkbox wall.
- **State is always direct.** The five-state select is available without entering edit mode. Changing state preserves placements.
- **Pencil edit mode.** A small accessible pencil (`Edit commitment`) reveals optional course code, credits, common workload, and period placements.
- **Explicit Save / Cancel.** Cancel discards draft metadata and placement changes. Save updates the summary, cards, Home, notices and projection.
- **No prerequisite or source-URL form.** Removed from the data, UI and prototype. Planning conversations handle prerequisites; no provenance machinery here.
- **No in-pop-up proposal/fixture noise.** Removed the helper sentence, `Proposed · Sample` badge and `sample fixture` label. The only sample-data caveat is the prototype controls header and this file.
- Non-university commitments use the same compact pattern: state is direct; the pencil edits workload and placements only.

## What this prototype still proposes

| Proposal | Why it is here |
|---|---|
| Window = **all current periods + next two future periods** | The original picked one current period. With November nested in Fall, that silently drops one. The rule is labelled in the Roadmap timeline. |
| Timeline bars pack into **lanes** when periods overlap | Keeps dates true and labels legible without nesting or merging columns. `Nov` takes lane 2 under Fall; Winter and Spring stay in lane 1. |
| A timeline on Roadmap as well as Home | The board's columns alone imply sequence, not containment. The Roadmap strip shows the same dates above the columns. |
| Every placement shows the same card, with a "Same commitment · also in …" line | The columns remain placement lists. The repeated card is one record, not a duplicate. Selecting it outlines every appearance. |
| Multiple current periods stack in the Home header | `Fall 2026` and `also current November 2026`, each with its own days-left count. No first-current shortcut. |
| Current marks on every current column and projection column | Both current periods are obvious, including in the projection. |
| Notices can duplicate across overlapping current placements | A planned shared card produces a notice in each current period it occupies. Surfaced in "What changed" so it can be reviewed, not treated as settled. |
| University projection is filtered by a proposed **University period** flag | November is unmarked, so `CS 2124` placed there no longer makes November a projection semester. Click any period heading to toggle the flag. **This remains a proposal until Simon confirms it.** |
| Unknown credits stay unknown | Blank credits are `null`, not 0. The course shows `—`, per-period totals get `+ ?`, and the grand total shows `+ unknown` and excludes unknown values. |
| Per-period totals include placements; grand total counts records once | A course placed in two marked university periods shows its credits in both columns but once in the total. The rule is stated above the projection. |
| Hide university courses is view-only | Records, placements, and projection are unchanged. Empty visible columns remain and read "Nothing placed". |

## The pop-up

Default view:

- Title and compact summary: code, workload, state, credits.
- Five-state select, directly available.
- Period names as read-only text.
- Pencil button for optional core details.

Edit mode (pencil):

- University: optional course code, numeric credits, workload, period checkboxes.
- Non-university: workload and period checkboxes.
- Save commits; Cancel restores the saved values and placements.
- Closing with the X also leaves saved data untouched.

The separate period editor (click a period heading) keeps the proposed **University period** checkbox and its `Proposed` tag. It is not part of the commitment pop-up.

## Prototype-only control panel

At the top of every view, separated by a dashed border and titled **Prototype controls**. It carries the one fixture caveat: `fixture data, not verified`.

- **Scenario**: No overlap / Overlap. Overlap adds November 2026 and shared Fall + November placements.
- **Date**: Before (15 Oct), During (19 Nov), After (5 Dec), Gap (18 Aug, no current period).
- **Reset**: restores the current scenario at 19 Nov, clears selection, edits, and hide state.
- **What changed**: a concrete summary after scenario, date, selection, state, save, period-mark, hide, or reset actions.
- **State**: selected commitment id/state/placements, selected period mark, current periods, visible periods, view, and missing-period warnings.

## Guided review (3 steps)

1. **Compact default.** Roadmap → Periods, Overlap, During. Click **Data Structures**. The pop-up shows the familiar summary, a five-state select, read-only periods, and a pencil. No metadata form is open. The state select still has all five states.
2. **Edit and cancel/save.** Click the pencil. Change code, credits, workload, or period checkboxes. **Cancel** returns the saved summary and changes nothing elsewhere. Reopen, change, then **Save**: cards, Home, notices and projection update. Clearing credits shows `—`, `9 cr + ?` and `36 + unknown`; blank is not 0.
3. **State and period proposal.** Change state directly without the pencil; placements stay. **Completed** leaves Home and the board but stays in projection; **Dropped** also leaves projection. Click the **November 2026** heading and toggle **Mark as a university period** to see projection move between 4 and 5 periods. Toggle it back.

## Interaction checks run

- Build: `npm run build` passes.
- Default pop-up: no metadata form; pencil button has accessible name `Edit commitment`; state select and read-only periods visible.
- Pencil: edit mode reveals code/credits/workload and period checkboxes for a university course; non-university has workload and periods only.
- Save: code/credit/workload/placement edits update the compact summary, the cards and University projection. Clearing credits yields unknown credits and `+ unknown` totals.
- Cancel: draft changes are discarded; saved values and all views stay unchanged.
- State: all five options; direct changes preserve placements; completed stays in projection, dropped leaves it.
- Text removal: no `Prerequisite`, `Source URL`, helper sentence, `Proposed · Sample`, or `sample fixture` inside the commitment pop-up.
- Period flag: November starts unmarked; marking it expands projection to 5 periods and shows the multi-placement note; unmarking returns to 4.
- Non-university: C Programming/Club use the compact default and workload/period edit mode successfully.
- Layout: desktop and short 954×466 window checked. On short windows the editor is a full-height right drawer, so close it to reach Reset. The 760 px stacked layout/bottom sheet was not exercised.

## Open questions for Simon

- The **University period** marker is still a proposal; should periods carry an explicit university flag in the settled model?
- Should completed university courses stay in projection, and should unknown credits be excluded from totals with a `+ unknown` marker?
- Is repeating the card in every placement the right representation, or should one column own the full card and the others show a compact reference?
- Should the overlap timeline live on Roadmap, Home only, or both?
- When several periods are current, should one planned shared commitment create one notice or a notice per current period? The prototype shows one per period.
- Is “all current + next two future” the right window, and should Home use the same rule?
- If hiding university courses empties a period, keep the empty column or hide the period?
