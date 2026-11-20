# Synthesis brief: Simon's feedback on the bake-off

Distilled from Simon's annotated walkthrough (scrawl capture, 2026-11-19). Simon's word outranks this file; if he corrects something in chat, update here.

Source frames: `/home/simon/.local/share/scrawl/captures/1795122955700.scrawl/frames-full/frame-01.png` … `frame-12.png` (red marks = what he's pointing at; heavy scribbles over a page = dislike).

## The one pattern to fix

**Too much text.** Every model filled the screen with labels, subtitles and explainers that restate each other. Simon's example (DeepSeek Home): "Sheet 01 · what is true now", "Current Focus", "Active commitments only. Resume notes, placement, and the next two periods", "Active commitments · 05 on the board", "Resume = where you left off" — five strings saying one thing. He reads them expecting new information and finds none. "No app that you ever look at that's quality has that type of thing." The UI must be self-explanatory without captions.

## Verdict on the eight

Good (pull from these): **Opus** (4321), **DeepSeek** (4326), **GLM-5.3-flash** (4325), **GPT-6.1 Sol** (4322).
Not worth using: Astra (4323, "horrible"), Muse (4328), Hy4 (4327), GLM-5.3 (4324).

## Liked → keep

| From | What | Where to look |
|---|---|---|
| Opus A | The overall blueprint vibe; drawing-frame grid references (A–E down the side, 1–8 across the top) as a detail touch | 4321/?variant=A, frame-01 |
| Opus B | Top timeline strip: period bars over months, today marker, "Winter break starts in 3 wk" — see how much of the current period is left at a glance | 4321/?variant=B, frame-02 |
| GLM-5.3-flash B | Period progress header: "FALL 2026 · ENDS DEC 18 — 29 DAYS REMAIN — next: Winter Break → Spring 2027" | 4325/?variant=B, frame-09 |
| GLM-5.3-flash B | Centered single column with generous side margins; very readable; stacked commitment cards ("focus stack") — he wants Resources to look like this list too | 4325/?variant=B, frame-08 |
| DeepSeek | Better contrast than Opus; cards highlight their background on hover ("a big improvement") | 4326/?variant=A&view=home, frame-04 |
| DeepSeek Roadmap | Period columns: at a glance "Fall 2026 has these things". "Hide university courses" toggle (then only one thing left). "No period decided" row at the bottom | 4326/?variant=A&view=roadmap, frame-05 |
| DeepSeek Resources | Evaluated / Not evaluated badge; saved date; link domain shown right under/next to the name ("just as recognizable as the name") | 4326/?variant=A&view=resources, frame-06 |
| Sol Roadmap | Simple: current period, next, next | 4322/prototype/current-focus?variant=A&view=roadmap |
| Sol University projection | Planning future semesters in one easy place | 4322 (roadmap / projection view) |
| Sol Resources | Master–detail: list on the left, detail on the right. Combine with DeepSeek's row data | 4322/…&view=resources |
| Sol overall | Plain background is easier to read — but he prefers the blueprint theming. Want both: blueprint character *and* Sol-level readability | frame-10 |

## Disliked → avoid

- **Opus:** messy, lines everywhere, hard to read; too much text per card; goals strip at top is just more text; right-hand title-block sidebar (project blurb, sheet index, general notes, drawn by/date/scale) is "way too much information… I'm not even reading any of it". Knowledge outline: low contrast between rows/badges and background.
- **DeepSeek:** the giant "CURRENT FOCUS" title and its stacked subtitles; repeated section labels; "**52 days** since the plan was last reviewed" — he didn't understand it until he read the small print.
- **DeepSeek layout:** too much empty space to the right on Resources; shrink content into a centered column rather than filling the width.
- **DeepSeek Roadmap:** five periods is too many.
- **DeepSeek Resources:** the intro paragraph ("Saving creates no obligation…"); the type column isn't important.
- **GLM-5.3-flash:** badges don't line up across cards (ragged); he doesn't like its Resources *content*, only the layout idea.
- **Sol:** repeated filler phrases; Home lays out goals → all courses → future courses so it reads like everything is due *now* — the opposite of reducing choice paralysis. "Summer 2026" tacked on the end of the roadmap is confusing. Knowledge page: huge blank gap between topic names and rating controls far right.

## Roadmap period window (his words, condensed)

Show about **three periods**: the current one plus the next two (in fall: Fall 2026, Winter break, Spring 2027; in spring he'd see Spring, Summer, Fall). He doesn't care about next summer yet. Previous/ended periods can exist but stay out of the way (only matter if they hold leftovers). **No period decided** sits at the bottom. Period lengths vary by learner (semesters, quarters, months), so the window should be "current + next N", not calendar-fixed.

## Also from the walkthrough

- **Be creative.** Sol was the most readable but "not nearly as creative"; Simon wants the blueprint character and a real art direction, just without the clutter. Opus "throws a little too much in my face": keep the vibe, cut the volume.
- **Knowledge behaviour is already settled** in [Knowledge profile views](https://github.com/simonteague6/blueprint/issues/10#issuecomment-6934354513): collapsed outline is the default; the graph is optional. Only its look is open here: contrast, compactness, ratings close to names.
- **Variants should test his likes and dislikes**, not explore unrelated ideas.

## Still open (Simon decides)

- **Review-age nudge** ("not reviewed lately"): his only reaction was confusion at "52 days". Proposed: drop it from Home. The **period notice** is confirmed MVP scope (issue #6): passive, changes nothing, not a backlog, disappears when the commitment is started, moved or dropped. Proposed home for it: folded into the period header/timeline (e.g. a small count on the period it belongs to) and listed in full on Roadmap.
- **Dark blueprint vs light drafting paper**: he likes the blueprint look (Opus/DeepSeek, dark blue) and GLM-flash/Sol readability (light). Test both.
- **Impeccable** (`/impeccable distill`, `/clarify`): follow-up pass for copy reduction after Simon picks a variant and approves it; not part of this build.
