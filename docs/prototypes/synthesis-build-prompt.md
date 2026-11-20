# Build brief: Current Focus synthesis prototype

You are the build session for Blueprint's synthesis prototype. Work only in `/home/simon/Projects/Blueprint.prototype-synthesis` (git worktree, branch `prototype/synthesis`, already checked out). Simon is the learner and the driver, and he may watch this tab and steer you.

## Read first, in this order

1. `/home/simon/Projects/Blueprint/docs/prototypes/synthesis-handoff.md`: product context, the eight-model bake-off, mechanics.
2. `docs/prototypes/synthesis-feedback.md` in this worktree. **This is your brief.** It holds Simon's verdicts on the bake-off: what he liked (with source port and URL), what he disliked, the roadmap period-window rule, and the open calls. His words outrank every bake-off model's self-recommendation and every skill default.
3. `GLOSSARY.md`. Use its terms exactly, and respect each term's _Avoid_ list in UI copy too. For example, write "No period decided", never "later" or "backlog".
4. The annotated frames named in the feedback file (`/home/simon/.local/share/scrawl/captures/1795122955700.scrawl/frames-full/frame-NN.png`). The red marks show what he's pointing at.
5. The four good bake-off prototypes are still running, and their worktrees sit beside this one. They are read-only to you:
   - Opus: `../Blueprint.prototype-claude-agent-opus`, port 4321
   - DeepSeek: `../Blueprint.prototype-deepseek-v4.1-flash`, port 4326
   - GLM-5.3-flash: `../Blueprint.prototype-glm-5.3-flash`, port 4325
   - GPT-6.1 Sol: `../Blueprint.prototype-openai-gpt-6.1-sol`, port 4322, path `/prototype/current-focus`

   Open the screens the feedback cites and inspect the code and fixtures behind them. Reuse their realistic fixtures: Simon's UTSA courses (Data Structures, C Programming, Discrete Math, Applied Linear Algebra), Skill Shelf CLI, the club record-store app, goals such as the Summer 2027 internship, periods Fall 2026 / Winter break / Spring 2027 / Summer 2027, and saved resources such as LLM from Scratch, Go by Example, AWS Cloud Essentials, DDIA, and MIT 6.1810. Today is **19 Nov 2026**.

## Skills

- **`prototype`**: follow its UI-branch workflow. The prototype is throwaway, holds state in memory, is trivial to run, and switches variants with `?variant=`.
- **`design-taste-frontend`** (Taste Skill **v2.1.5**, already installed at `.agents/skills/design-taste-frontend/`; Node 26 and `/usr/bin/chromium` are verified):
  - Use the **app-screens route** only. Read `references/app-screens.md` whole, deal with `draw.mjs --app`, and self-review with `inspect.mjs --app` in a real browser. Its rules are your craft constraints: colour on data, not chrome; flat surfaces; no hero header; rows that don't end ragged; every block shows real data on the first screen.
  - The dealt style is input, not a mandate. **The blueprint / technical-drawing character is the brief.** Keep the dealt style's craft (type, spacing, colour budget) and bend its look toward blueprint. No stock photography.
  - Run the look-and-fix rounds. Check desktop width, and narrow width as a sanity check.
- Do **not** install or use Impeccable. Simon will approve a later Impeccable pass himself.

## What to build

One app with five views: **Home (Current Focus)**, **Roadmap** (with a University projection sub-view), **Resources**, **Knowledge**, and **Goals** (a lean stub is fine). Navigation is quiet and compact. There is no title-block sidebar and no sheet-index essay.

### Home

- **Period header.** Combine the Opus B timeline strip with the GLM-flash "29 days remain" header. Show the current period, how much of it is left, a marker for today, and the next one or two periods ("Winter break · in 3 wk").
- **Active commitments.** Show them in a centered column, in the spirit of the GLM-flash focus stack. Each card has:
  - the title
  - a quiet type marker
  - the one-line resume note
  - placement, workload and goal badges in **fixed columns that align across cards** (Simon hated ragged badges)

  Add a DeepSeek-style hover highlight. Contrast should be at least DeepSeek level and readability at Sol level.
- **Only active commitments.** Planned and future items must not make Home read as if everything is due now.
- **Optional detail.** Opus's drawing-frame grid references (A–E / 1–8), only if they stay subtle and add no clutter.

### Copy discipline

This is a hard rule and Simon's top complaint:

- No subtitles or eyebrows that restate the title.
- No explainer paragraphs.
- No "Sheet 01 · what is true now".
- At most one short label per section.
- Every visible string must carry information that appears nowhere else on screen. If removing a string loses nothing, remove it.
- Prefer data over prose.

### Roadmap

- DeepSeek's period columns, limited to a **window of the current period plus the next two**.
- Ended periods appear only if they hold leftovers, collapsed and out of the way.
- A "No period decided" row at the bottom.
- A "Hide university courses" toggle.
- A **University projection** sub-view in the spirit of Sol, showing university courses across future semesters.

### Resources

- Sol's master–detail layout: list on the left, detail on the right.
- Rows carry DeepSeek's data: the name with the link domain right under it, the saved date, and an Evaluated / Not evaluated badge. Type is de-emphasised or dropped.
- The detail pane shows the latest evaluation as a compact definition list.
- Centered and width-constrained, with no empty void on the right.

### Knowledge

- A collapsed topic outline. This behaviour is settled in issue #10.
- Proficiency ratings: none / beginner / intermediate / advanced / expert. Unreported is shown distinctly and is not a level.
- High contrast, with ratings close to the topic names rather than far right across a blank gap. Compact and centered.

### Nudge and period notices

- **No review-age nudge on Home.** Simon was confused by DeepSeek's "52 days since last reviewed".
- **Period notices** are confirmed MVP scope, per issue #6:
  - They are passive, change nothing, and are not a backlog.
  - A notice disappears when its commitment is started, moved or dropped.
  - Current Focus still lists active commitments regardless of placement.
- **Default placement:** a small count on the relevant period in the header, and the full list on Roadmap.
- Make start, move and drop work in memory so the notice visibly clears.

## Variants

Build three, switchable with `?variant=A|B|C`, with a small unobtrusive switcher. All three share the same information architecture and differ only on the axes Simon hasn't settled:

- **A: Blueprint, dark.** Deep blueprint blue with real contrast and a fine grid.
- **B: Drafting paper, light.** A cream or white sheet with blue linework, at GLM-flash/Sol readability. Same layout as A.
- **C: your strongest taste-driven take.** It must still honour every rule above, and should test one of Simon's likes or dislikes. State in one line what C tests.

Every variant shows a small "synthesis · claude-agent/opus" mark in a corner.

## Mechanics

- Put the code under `prototypes/synthesis/`, using minimal Vite + React or whatever runs most simply.
- Serve persistently on **port 4329** with `hc run --bg --outlive-parent <command>`, bound to 127.0.0.1, and leave it running. Confirm each variant and view returns 200.
- **Never kill or touch the servers on ports 4321–4328.** Never modify the other worktrees.
- Commit prototype files locally on `prototype/synthesis` using Conventional Commits. **Never push, and never post anything to GitHub.** Don't commit `node_modules`, `.taste-skill/` output, or the untracked `opencode.json`. Committing `.agents/` and `skills-lock.json` is fine.
- Write `prototypes/synthesis/DESIGN.md` using short tables and bullets. Cover:
  - each design decision, and the line of Simon's feedback it answers
  - what each variant tests
  - the dealt Taste style and how you bent it toward blueprint
  - how the nudge and period notices are handled

## When done, report concisely

- The URLs for each variant and view.
- One line per variant on what it tests.
- The nudge/notice choice.
- How many Taste rounds you ran and the top issues they caught and fixed.
- Anything you couldn't do or deviated on, stated plainly.
- Paths to your final self-review screenshots.
