# Synthesis prototype: design notes

Throwaway. Run with `npm install && npm run dev`, then open `http://127.0.0.1:4329/?variant=A`. URL params: `variant=A|B|C`, `view=home|roadmap|resources|knowledge|goals`, `mode=projection` (roadmap). ← and → cycle variants unless a form control has focus.

## Decisions and the feedback they answer

| Decision | Feedback line |
|---|---|
| Home has no title or subtitle stack. The h1 is the period name ("Fall 2026"), and the only section label is "Active 6" | "Too much text… five strings saying one thing" |
| Period header: name, dates and "22 days left" on one line, over a timeline strip (month ticks, period bars, today line, elapsed fill) | Opus B strip + GLM-flash "29 DAYS REMAIN" |
| Strip annotations sit under each bar: "in 3 wk" under future periods and a notice count under the period it belongs to | "Winter break starts in 3 wk"; notice folded into the header |
| A centred 760px column of active commitments only. Cards show the title, a quiet type marker (course code or type word, mono, muted), and a one-line resume note | GLM-flash focus stack; Sol read as "everything due now" |
| Badges sit in a fixed `200px / 100px / 1fr` grid (placement, workload, goals), so the columns line up across cards | GLM-flash "badges don't line up" |
| Hover lifts the card background one step and darkens its border | DeepSeek hover "a big improvement" |
| Roadmap columns show the current period plus the next two, computed as "current + next N" rather than from a calendar | "Show about three periods… not calendar-fixed" |
| Ended periods appear only while they hold notices, as a narrow hatched stub ("Summer 2026 · 2 notices") that expands | "Previous periods… only matter if they hold leftovers" |
| "No period decided" row at the bottom, plus a "Hide university courses" toggle | DeepSeek Roadmap |
| University projection: one column per semester holding university courses, with credit totals | Sol projection "planning future semesters in one easy place" |
| Resources: centred 1040px master–detail. Rows show the name, the domain under it, the saved date and an Evaluated / Not evaluated badge. No type column | Sol layout + DeepSeek row data; "type column isn't important"; "empty space to the right" |
| Detail pane: note, saved date, linked commitment, then the latest evaluation as a definition list | Sol detail |
| Knowledge: a 480px collapsed outline with the rating in a fixed column about 20px after the longest name. The meter is 4 segments in the data hue plus the level word. Unreported is a dashed italic pill, distinct from None (empty meter) | Opus low contrast; Sol "huge blank gap" |
| Navigation is a quiet inline tab row sharing the content column's edge. No sidebar, no title block | Opus title block "way too much information" |
| No intro paragraphs anywhere. The resources view has no "saving creates no obligation" copy | DeepSeek Resources intro |

## Variants

| | Look | Tests |
|---|---|---|
| A | Deep blueprint blue `#0b2545` with a 24/120px fine grid, near-white ink, light-blue data hue `#7cc4ff` | Whether the dark blueprint (Opus/DeepSeek vibe) stays readable at DeepSeek-plus contrast once the clutter is gone |
| B | Light stone sheet `#f3f3f0`, white cards, blue linework and grid, blue `#1d5fbf` on the current period | Whether drafting paper delivers GLM-flash/Sol readability while still reading as a blueprint. Same layout as A |
| C | The dealt ledger with its colour kept out: blue-grey ground, ink chrome, blue only on the current period, a drawing frame with A–E / 1–8 grid references, no grid | **Can the Opus blueprint vibe come from drawing conventions (frame, grid refs, hatching, timeline) instead of blue fill, with Sol's plain-background readability?** |

## Dealt Taste style and the bend

- Dealt with `draw.mjs --app --kind workspace`: **Achromatic ledger** (light). Ink chrome, one chart hue `#1d5fbf` on the main data element, a small signal hue, Geist, tight radii (8/6), one 12px gap, no shadows.
- Kept: the type scale (24/16/30/14/12), the radii, the single gap, no shadows, the near-black primary button with grey pill secondaries, tabular figures, and colour only on data and status.
- Bent toward blueprint:
  - The "one hue on the main data element" became the current period: the elapsed fill, the current column's rule and the proficiency meters.
  - The sheet's own face option, "every figure in Geist Mono", is used for dates, codes, counts and domains, so the screen reads like annotations on a drawing.
  - Ended periods use drafting hatch. C adds the frame and grid references.
- Deviations from the app rules, on purpose:
  - A's navy ground. The rules ban navy dark themes; the brief requires it. The inspector reports colour sprawl of about 34%.
  - The page grid is drawn with hard-stop `linear-gradient` linework, marked `taste-skill-ignore`, and the drafting hatch is done the same way.
  - Mono for figures (lint WARN).
  - A top tab row instead of the dealt "open plane" sidebar, because the brief asks for quiet, compact navigation and a centred Home.

## Nudge and period notices

- **No review-age nudge anywhere.**
- Period notices are passive. A notice exists only while a commitment is unstarted in the current period, or unfinished and placed only in ended periods.
- Home shows a count chip under the period it belongs to ("2 notices" under Summer 2026, "1 notice" under Fall 2026). Clicking the chip opens Roadmap with the ended period expanded.
- Roadmap shows each notice on its card ("Not started", "Unfinished · Summer 2026 ended") with Start, Move and Drop. These work in memory: the notice clears, the ended stub disappears when it has no notices left, the header chip updates, and a started commitment appears on Home.
- Current Focus still lists every active commitment regardless of placement. Skill Shelf CLI shows "No period decided".

## Fixture notes

- Periods: Fall 2026 runs 24 Aug – 11 Dec, Winter break 12 Dec – 18 Jan, and Spring 2027 19 Jan – 8 May. Today is 19 Nov.
- UTSA codes and credits for future semesters are sample data.
