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
- Existing fixtures. UTSA codes and credits are sample data, not verified.

## What this prototype proposes

| Proposal | Why it is here |
|---|---|
| Window = **all current periods + next two future periods** | The original picked one current period. With November nested in Fall, that silently drops one. The rule is labelled in the Roadmap timeline. |
| Timeline bars pack into **lanes** when periods overlap | Keeps dates true and labels legible without nesting or merging columns. `Nov` takes lane 2 under Fall; Winter and Spring stay in lane 1. |
| A timeline on Roadmap as well as Home | The board's columns alone imply sequence, not containment. The Roadmap strip shows the same dates above the columns. |
| Every placement shows the same card, with a "Same commitment · also in …" line | The columns remain placement lists. The repeated card is one record, not a duplicate. Selecting it outlines every appearance. |
| Multiple current periods stack in the Home header | `Fall 2026` and `also current November 2026`, each with its own days-left count. No first-current shortcut. |
| Current marks on every current column and projection column | Both current periods are obvious, including in the projection. |
| Notices can duplicate across overlapping current placements | A planned shared card produces a notice in each current period it occupies. Surfaced in "What changed" so it can be reviewed, not treated as settled. |
| University projection is filtered by a proposed **University period** flag | November is unmarked, so `CS 2124` placed there no longer makes November a projection semester. Click any period heading to toggle the flag. The mark is not a settled model field. |
| Optional university metadata in the course editor | Course code, numeric credits, workload, prerequisite text, source URL. `Data Structures` carries illustrative sample values; other courses keep unknown fields empty. Fields are proposed, not settled requirements. |
| Unknown credits stay unknown | Blank credits are `null`, not 0. The course shows `—`, per-period totals get `+ ?`, and the grand total shows `+ unknown` and excludes unknown values. |
| Per-period totals include placements; grand total counts records once | A course placed in two marked university periods shows its credits in both columns but once in the total. The rule is stated above the projection. |
| Hide university courses is view-only | Records, placements, and projection are unchanged. Empty visible columns remain and read "Nothing placed". |

## The pop-up

Selecting a card or projection row opens one compact editor:

- Top summary: course code, workload, state, credits. `Data Structures` has `CS 2124`, 3 credits, Heavy, Active.
- **State** is one accessible select with all five settled states. There are no transition gates and placement is never narrowed.
- **Course metadata** appears only for university courses. Code and credits can be cleared; blank means unknown. Workload offers Unknown / Light / Medium / Heavy. Prerequisite and source URL are optional and explicitly tagged **Proposed · sample**.
- Period checkboxes remain. Dropping or completing does not remove placements.
- The old "Appears in N visible columns…" footer is gone. Debug explanations live in the prototype panel only.

Click a period heading to open a small period editor with the proposed **University period** checkbox. The semester fixtures start marked; Winter break and November 2026 start unmarked.

## Prototype-only control panel

At the top of every view, separated by a dashed border and titled **Prototype controls**:

- **Scenario**: No overlap / Overlap. Overlap adds November 2026 and shared Fall + November placements.
- **Date**: Before (15 Oct), During (19 Nov), After (5 Dec), Gap (18 Aug, no current period).
- **Reset**: restores the current scenario at 19 Nov, clears selection, edits, and hide state.
- **What changed**: a concrete summary after every scenario, date, selection, state, placement, metadata, period-mark, hide, or reset action.
- **State**: selected commitment id/state/placements, selected period mark, current periods, visible periods, view, and missing-period warnings.

## Guided review (3 steps)

1. **See the overlap and the course.** Roadmap → Periods, Overlap, During. Fall and November both have `Current`; the timeline puts November on lane 2. Click **Data Structures**: both cards outline and the editor shows the top summary plus proposed metadata. The state select has five options.
2. **Change state and values.** Choose Paused, Completed, then Dropped. Placements stay at 2. Completed leaves Home and the board but stays in projection; Dropped also leaves projection. Clear **Credits** to see `—`, `9 cr + ?` in Fall, and `36 + unknown` in the total. Clear **Course code** to see `No code`.
3. **Mark the period.** Close the editor. Click the **November 2026** heading and toggle **Mark as a university period**. Projection changes from 4 to 5 periods and `CS 2124` now shows in both Fall and November with the unique-total note. Toggle it off again. Try **Hide university courses**, **No overlap**, **After**, and **Gap**.

## Interaction checks run

- Build: `npm run build` passes.
- Five states: active → paused → completed → dropped → active; 2 placements kept each time. Home active-only updates; completed is excluded from Roadmap but kept in projection; dropped is removed from both.
- State rendering: Paused appears on the card; Completed and Dropped appear in the editor summary; all five options are present in the select.
- Metadata: code clears to `No code`; credits clear to blank/unknown and restore; credits 4 updates Fall to 13 cr and the unique total to 40; workload changes; prerequisite and source clear and remain optional.
- Unknown credits: Data Structures `—`, Fall `9 cr + ?`, grand total `36 + unknown`, with the explanatory note. Not treated as 0.
- Shared record: both Data Structures cards highlight; editor shows 2 placements; projection rows for the same record highlight.
- Placements: unchecking/rechecking November updates the column and placement line. The projection does not change for unmarked November, and the panel says so.
- Period mark: November starts unmarked; marking it makes projection show 5 periods and the `CS 2124` multi-placement note; unmarking returns to 4. Fall starts marked.
- University courses: C Programming opens the same metadata editor with empty prerequisite/source fields, so unknown values are not invented.
- Hide university courses: view-only note; projection still lists courses; Reset restores.
- No editor footer matching “Appears in … visible columns”.
- Layout: desktop 1200/900 and a short 954×466 window. The short-height editor switches to a full-height right drawer; 760 px stacked layout not exercised.

## Open questions for Simon

- Are the proposed metadata fields wanted at all, and should prerequisites/source be stored? This prototype does not decide their shape or truth.
- Is a per-period **University period** flag the right way to keep projected semesters separate from ordinary overlapping periods?
- Should completed university courses stay in projection, and should unknown credits be excluded from totals with a `+ unknown` marker?
- Is repeating the card in every placement the right representation, or should one column own the full card and the others show a compact reference?
- Should the overlap timeline live on Roadmap, Home only, or both?
- When several periods are current, should one planned shared commitment create one notice or a notice per current period? The prototype shows one per period.
- Is “all current + next two future” the right window, and should Home use the same rule?
- If hiding university courses empties a period, keep the empty column or hide the period?
