# Synthesis prototype: accepted Roadmap and commitment editor

In-memory prototype and MVP UI starting point, selected in [Degree plan vs unified roadmap view](https://github.com/simonteague6/Blueprint/issues/9). Canonical branch: `prototype/synthesis`. The review build is also preserved on `prototype/roadmap-overlap`.

The visual direction is **A — dark blueprint**. Reuse this code for the MVP and apply an Impeccable polish pass during implementation. Demo controls, fixture data, and in-memory storage are not production functionality.

## Run

```sh
cd prototypes/synthesis
npm ci
npm run dev:overlap
# http://127.0.0.1:4340/?view=roadmap

npm run dev:goals
# http://127.0.0.1:4331/?view=goals&layout=A
```

`npm run dev` serves the prototype on 4329. `npm run build` checks the build; `npm run preview:overlap` serves the built files on 4340 and `npm run preview:goals` on 4331.

## Goals view (issue #24)

Prototype branch: `prototype/goals-view`, based on the approved `prototype/synthesis` code and visual variant A. The goal record is title plus five brief SMART components; target timeframe is free text, never a structured date. Goals have no completion or lifecycle state. Career direction is an optional singleton. Goals link many-to-many to commitments and never to topics or periods.

Three layouts render on the same `?view=goals` route, switchable with `?layout=` and the floating **Goals layout** bar (or the left/right arrow keys while on Goals):

- **A — Sheets:** a narrow column. Career direction sits above a stack of goal cards. A collapsed card shows title, timeframe, measurable success, and its linked commitments; expanding it adds the five SMART fields. First goal starts expanded.
- **B — Ledger:** a goal rail with **Career direction** as its first entry, and one detail pane. The pane shows the selected goal's SMART fields and a fuller commitment list; the direction entry shows its text. This borrows the Resources master–detail shape.
- **C — Board:** goals become columns, with career direction as a top band. A commitment linked to several goals repeats in each relevant column, making the many-to-many link visible. A final **No goal yet** lane holds standalone commitments. Goal titles open a goal detail drawer.

Every linked commitment row opens the existing commitment drawer (state, periods, edit). Selecting a commitment closes an open goal drawer; Escape closes either. The roadmap prototype controls are hidden on Goals so the screen is not mixed with unrelated scenario and date controls.

Fixture notes: the four goals include one with no linked commitments; `Computer Organization` and `Programming Languages` are standalone commitments. `Skill Shelf CLI`, `C Programming`, `Build a tiny HTTP server in Go`, and `Analysis of Algorithms` support both the internship and Go backend goals, so shared rows and repeated board cards are visible.

## Review walkthrough (Goals)

1. Start at `?view=goals&layout=A`. Expand the second goal; click a commitment to open its drawer.
2. Switch to B. Select **Career direction**, then a goal. Check the commitment subline marks a record shared by two goals.
3. Switch to C. Open a goal title for the detail drawer; open a board card for the commitment drawer. Check the **No goal yet** lane and the zero-commitment goal.

## Roadmap and University projection

- One shared set of commitments and placements, not separate university and independent plans.
- Roadmap has **Periods / University projection**, with a view-only **Hide university courses** filter in Periods.
- Periods have learner-defined names and dates and may overlap. A learner can mark a period as a **University period**; there is no enforced semester calendar.
- University projection includes marked periods containing university-course commitments. A course in November does not make November an academic period automatically. Empty future university periods are not projected.
- The regular Roadmap timeline uses separate lanes for overlapping bars. Columns remain side by side in date order.
- Every period containing today is current. The window includes all current periods and the next two future periods. Home supports multiple current periods and no current period.
- Each placement shows the same commitment card; selecting it highlights its appearances. Editing changes one shared record.
- Completed university commitments remain in projection; dropped commitments do not. Home shows active commitments only.
- Credits are optional. Blank means unknown, not zero; totals flag unknown credits. Per-period totals include placements, while the grand total counts each commitment once.
- Hiding university courses changes the view, not saved data. Empty visible columns remain.
- Period notices are passive. The prototype shows a planned commitment's notice under each current period it occupies and supports Start / Move / Drop.

## Commitment details

- Compact default: title, course code where present, workload, state, credits where relevant, and read-only placement names.
- All five states are directly selectable: **planned, active, paused, completed, dropped**. Transitions do not depend on placement.
- A small accessible pencil opens editing. University courses offer optional code, credits, common workload, and placement checkboxes. Non-university commitments offer workload and placements.
- **Save** applies draft metadata and placement changes; **Cancel** discards them. Closing also discards the draft. State changes are immediate and independent of the metadata draft.
- No dedicated prerequisite/source form, prerequisite enforcement, degree-audit logic, or verified/suggested metadata system. Prerequisites can be discussed during planning and resource evaluation.
- No fixture labels, proposal badges, explanatory footer, or metadata helper paragraph in the commitment pop-up.

## Prototype controls

The separate **Prototype controls** panel carries the fixture caveat and debugging information.

- **Scenario:** No overlap / Overlap. Overlap adds November inside Fall and shared placements.
- **Date:** Before, During, After, or Gap (no current period).
- **Reset:** restores the scenario and clears selection, drafts, and filtering.
- **What changed:** describes the latest interaction.
- **State:** selected record, saved state and placements, current and visible periods, and missing-period warnings.

UTSA course codes and credits are illustrative, unverified fixture data.

## Review walkthrough

1. Open Roadmap in Overlap / During. Select Data Structures: the summary is compact and its appearances are highlighted.
2. Change state directly. Open the pencil, change code, credits or placement, and try Cancel, then Save. Inspect the cards and University projection.
3. Click November's period heading and change **University period**. Projection includes November only while it is marked and contains a university course.

## Verification and handoff

Build and desktop browser checks cover scenarios, dates, shared selection, all five states, placement preservation, metadata clearing, Save/Cancel, filtering, projection, and reset. The final explicit Home-badge check after metadata Save was interrupted by a browser detach; direct state changes on Home were checked.

The 760 px stacked layout/bottom sheet remains unchecked. A short desktop window uses a full-height right drawer.

These are implementation checks, not unresolved product choices. Production validation, persistence, accessibility checks, mobile behavior, and Impeccable polish belong to implementation. An app-wide switch to disable university functionality is outside this MVP.
