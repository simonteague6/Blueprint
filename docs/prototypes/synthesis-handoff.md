# Handoff: Current Focus synthesis prototype

Written 2026-11-19 by the coordinating session (BP prototyping, tab 1). Read all of this before acting.

## What this is

**Blueprint** is a local-first learning-direction app — React UI + stdio MCP server + SQLite, driven through the learner's own AI agent; one local learner, no accounts, no sync. No app code exists yet. The planning map is [Blueprint MVP map](https://github.com/simonteague6/blueprint/issues/1); the live ticket is [Current Focus home and view layout](https://github.com/simonteague6/blueprint/issues/8): what should Home / Current Focus look like, how do the other views (roadmap, resources, knowledge, goals) sit around it, and does a passive "not reviewed lately" nudge belong. Read that ticket, its comments, and the handoff comment it links before anything else.

## What just happened: the eight-model bake-off

Eight isolated agent sessions each built a throwaway UI prototype from the same brief (prototype skill, UI branch, isolated worktree, local branch only, each served persistently). **All eight servers are still running** so you and Simon can compare live. Ordered by finish:

| Finish | Model | Layouts | Tokens (context) | URL | Worktree (beside the project) |
|---|---|---|---|---|---|
| 1 | openai/gpt-6.2-astra | 3 | 33.5K (5%) | http://127.0.0.1:4323/?variant=A | `Blueprint.prototype-openai-gpt-6.2-astra` |
| 2 | opencode-go/muse-spark-1.3-contributor | 4 | 63.2K (6%) | http://127.0.0.1:4328/?variant=A | `Blueprint.prototype-muse-spark-1.3-contributor` |
| 3 | opencode-go/hy4-flash-free | 3 | 69.6K (7%) | http://127.0.0.1:4327/?variant=A | `Blueprint.prototype-hy4-flash-free` |
| 4 | opencode-go/glm-5.3 | 3 | 72.8K (7%) | http://127.0.0.1:4324 | `Blueprint.prototype-glm-5.3` |
| 5 | opencode-go/glm-5.3-flash | 3 | 82.3K (8%) | http://127.0.0.1:4325/?variant=A | `Blueprint.prototype-glm-5.3-flash` |
| 6 | claude-agent/opus | 4 | 153.3K (77%) | http://127.0.0.1:4321/?variant=A | `Blueprint.prototype-claude-agent-opus` |
| 7 | openai/gpt-6.1-sol | 3 | 118.1K (59%) | http://127.0.0.1:4322/prototype/current-focus?variant=A | `Blueprint.prototype-openai-gpt-6.1-sol` |
| 8 | opencode-go/deepseek-v4.1-flash | 4 | 197.3K (20%) | http://127.0.0.1:4326/?variant=A | `Blueprint.prototype-deepseek-v4.1-flash` |

Each model's own pick and its nudge verdict:

- **Opus** — recommends layout A "sheet set"; nudge: none (built a toggle so it can be judged live); period notices grouped one line per period. Defense: `prototypes/home-focus/README.md` in its worktree.
- **GPT-6.1 Sol** — recommends A; quiet review date + collapsed placement notice. Defense: `prototypes/current-focus/DESIGN.md`.
- **GPT-6.2 Astra** — recommends the "detail sheet"; passive period notes moved to Roadmap, not Home.
- **GLM-5.3** — kept the nudge as a **revision-cloud annotation** (drafting notation). Defense: `prototype/home-layout/DEFENSE.md`.
- **GLM-5.3-flash** — passive notes block, Home only. Defense: `prototype/home-current-focus/DEFENSE.md`.
- **DeepSeek V4.1 flash** — recommends A with borrowings from B/C; margin notices + 45-day review line.
- **Hy4 flash (free)** — recommends A "Drawing Sheet"; no review-nag on Home, passive timing note in the margin. Defense: `prototype/DEFENSE.md`.
- **Muse Spark 1.3 (contributor)** — rejected the nudge entirely, goals-only revisit line.

**Simon's own rankings and notes** live in `/home/simon/Projects/Blueprint/docs/prototypes/model-bake-off.md` — he may not have filled them in yet. Read that file before and while you work; his verdicts there and in your conversation outrank every model's self-recommendation above.

The exact brief every model received — your standing direction too:

> Prototype the home screen for **Blueprint**, a local-first learning-direction app (React UI + stdio MCP server + SQLite) driven through the learner's own AI agent — one local learner, no accounts, no sync. No app code exists yet: you're designing from a blank page, not extending anything.
>
> **Question:** what should Home / Current Focus look like, and how do the other views (roadmap, resources, knowledge, goals) sit around it? Also decide whether a passive 'not reviewed lately' nudge belongs, and where. Home is the star; the other views may stay stubs, but how they sit around Home is part of your answer.
>
> **Direction:** the finished app should feel like an actual blueprint — drafting-table, technical-drawing character — not a generic dashboard. But earn the look: reason first from what the learner needs the moment the app opens (what am I working on, where did I leave off, what's around the corner), and let that drive layout and hierarchy. Be opinionated and creative; the strongest answer is one you can defend from the problem.

## Your mission

Simon — the learner, the driver — will chat with you in this tab and **send screenshots of the parts he liked** across the eight prototypes. Your job:

1. Identify what each screenshot shows and which prototype it came from — they're all still running and their worktrees are beside the project, so inspect the actual code/data behind anything he points at.
2. Help him settle the ticket's open calls: Home layout, how the other views sit around it, and the nudge verdict (the eight split three ways: reject it / keep it quiet in a passive spot / move it off Home).
3. Draft and build **one focused synthesis prototype** that combines the liked parts into a coherent design — with real polish: this round uses the **Taste Skill**.

Discuss before building; he decides. This is still a throwaway prototype: in-memory state, trivial to run, the blueprint aesthetic earned by hierarchy rather than bolted on.

## Taste Skill setup (before building)

- Install: `npx skills add Leonxlnx/taste-skill` (installs the `design-taste-frontend` skill; run it in this worktree).
- It needs **Node 22+** and **Chrome, Edge or Chromium**. Verify both (`node --version`, find a chromium binary) and tell Simon before proceeding if missing.
- Use the v2.1 **app-screens route** (`inspect.mjs --app`): quiet panels, aligned figures, colour spent on data — the right mode for an app UI, not a landing page.
- The skill deals 3 random art directions per page; its defaults are tuned for websites. Treat its rules as craft constraints, but the **blueprint aesthetic is the brief** — don't let a dealt direction override it.
- A taste build is heavier than a bare one (~30–45 min, a few hundred K tokens, self-review rounds in a real browser). That cost is sanctioned here — it's the whole point of this round.

## Mechanics (same rules as the bake-off)

- Work only in this worktree: `/home/simon/Projects/Blueprint.prototype-synthesis`, already on branch `prototype/synthesis`. Never push to origin. Never post anything to GitHub — discuss in your terminal.
- Use realistic fixtures from the handoff comment on the map, as the eight did.
- Serve persistently on **port 4329**: `hc run --bg --outlive-parent <your command>` — leave it running when you finish.
- Put "synthesis · your model" visibly in the prototype.
- The eight bake-off servers (4321–4328) belong to Simon — **don't kill them**.
- The ticket stays open. It gets resolved by Simon's reaction to your prototype, from the coordinating session — not by you.
