# How Todoist divides work between its MCP server, skill, and CLI

**Research date:** 2026-11-19  
**Scope:** Issue #19, "How Todoist divides work between its MCP server, skill, and CLI." The issue asks for the facts of Doist/Todoist's agent-facing architecture: what the SKILL.md targets (CLI vs MCP tools), how standalone-capable the MCP server is, how instructions are distributed across MCP tool descriptions, the SKILL.md, and CLI help text, and what the skill+CLI pairing buys over MCP tools alone. Facts only; no Blueprint decision. The issue was read with `gh issue view 19`; it was claimed (`--add-assignee @me`) and is closed with a summary comment. No other repository files were changed.

## Summary of the architecture

Doist ships **two parallel, self-contained agent surfaces** for the same Todoist API, not a layered pair:

1. **A hosted MCP server** (`https://ai.todoist.net/mcp`, streamable HTTP, OAuth; also installable via npm as `@todoist/todoist-mcp` or a Claude Code plugin). It carries its own complete instruction set: ~48 workflow-shaped tools with description-driven guidance, plus a 684-word server-level `instructions` document that routes between tools. No skill is needed or offered for this path.
2. **A CLI + Agent Skills pairing** (`td` from `@todoist/cli`, formerly `@doist/todoist-cli`). The CLI is a standalone product for terminal humans *and* agents; the SKILL.md (~6,000 words) teaches an agent to drive `td` through pull-based `--help` text. `td skill install <agent>` copies the maintained SKILL.md into each agent's skills directory.

Both surfaces are complete enough that Doist's own help article presents them as **alternatives**: "There are two ways to connect Todoist in Claude Code: the Todoist CLI or the Todoist MCP server… Once connected through either the CLI or MCP, Claude Code can: Read your Todoist tasks and projects. Create tasks and projects. Update tasks and projects."

## The three surfaces

| Surface | What it is | Instruction payload | Who Doist says it's for |
|---|---|---|---|
| **Hosted MCP server** (`ai.todoist.net/mcp`) | Streamable HTTP + OAuth; also `npx @doist/todoist-mcp` (stdio or self-hosted HTTP) and a Claude Code plugin that just wires the hosted URL | 48 tool descriptions (~1,500 words total, avg ~32 words each) + parameter schemas + 684-word server `instructions` + 1 prompt (`productivity-analysis`) + a task-list resource app | "A personal assistant using MCP" — Claude, ChatGPT, Cursor, VS Code, "or another MCP client" |
| **CLI + skill** (`td`, `@todoist/cli`) | npm CLI, OAuth `td auth login`, OS-credential-store tokens; `td skill install claude-code\|codex\|copilot\|cursor\|gemini\|pi\|universal` | SKILL.md: 497 lines, ~6,034 words, 42,228 bytes, single file, no `references/`; loaded on demand, then pulls `td <command> --help` (~145 words per command family; `td --help` ~350 words) | "A coding agent in your terminal" — agents with shell access, including ones with no MCP support (the `universal` target covers Amp, OpenCode, and anything reading `~/.agents/`) |
| **Claude Code plugin** (`doist/todoist-mcp` marketplace) | One-line install that wires the hosted MCP server; contains only `plugin.json` + `.mcp.json` pointing at `ai.todoist.net/mcp` | None of its own; it is a distribution wrapper for the MCP surface | Claude Code users; Doist calls it "the quickest" path in the help article |

The developer hub states the split explicitly: "Agents are first-class users of every Todoist app. Whether it's a personal assistant using MCP or a coding agent in your terminal, they get the same full-featured access." For plain Claude (chat, no Claude Code), a third path exists — the "Todoist connector (the recommended path), which works without setting up Claude Code."

## What the skill targets

The SKILL.md drives **the CLI only**. Its frontmatter says so directly:

- `name: todoist-cli`
- `description:` "Manage Todoist tasks, projects, labels, filters, sections, comments, reminders, and workspaces via the `td` CLI. Use when the user wants to view, create, update, complete, or organize Todoist items, or mentions tasks, inbox, today, upcoming, projects, labels, or filters."
- `compatibility:` "Requires the td CLI (@todoist/cli) to be installed and authenticated via 'td auth login'."

There are **no references to MCP tools anywhere in the SKILL.md** — the MCP path is never mentioned; the skill is not a front end to the server. It is an operator's manual for `td` (323 `td` command mentions). The MCP surface, conversely, ships no SKILL.md; the only `.agents/skills/` in the `todoist-mcp` repo are Doist's internal development skills (build-feature, fix-bug, review-changes, etc.) for agents working *on* the server.

## How standalone-capable the MCP server is

Fully usable with no skill. Evidence:

- **Distribution is MCP-native:** hosted URL + OAuth for Claude Desktop ("Add custom connector"), Cursor, VS Code, and any client via `mcp-remote`; or npm stdio with a `TODOIST_API_KEY`; or the Claude Code plugin. None of these install a skill.
- **The instruction budget is spent server-side.** The 684-word `instructions` field (in `src/mcp-server.ts`) states the division of labor explicitly: "What each tool does and how to fill its parameters is in the tool's own description and input schema. This section covers only what those cannot: which tool to reach for, and how tools relate to each other." It then covers date handling (reschedule vs update), finding things (find-activity vs find-completed-tasks), comment notification semantics, deletion and archiving order, templates, project-health staleness, and batch-failure retry rules.
- **Tools are workflow-shaped, not API-shaped.** `docs/tool-design.md`: "We use specialized workflow tools instead of 30+ API-endpoint tools… our goal is to provide a small set of tools that enable complete workflows, rather than just atomic actions." Examples: `add-tasks` (batch, max 25), `delete-object` (universal deletion), `reschedule-tasks` (preserves recurrence), `get-overview`, `find-tasks-by-date`, `manage-assignments`, plus OpenAI-spec-compatible `search`/`fetch` for ChatGPT integration.
- **Known gaps are documented, not hidden.** The server `instructions` admit one ("Templates cannot be listed through this server, so only use an ID or URL the user gave you"), and the help article's tips note "The Todoist MCP can't place a new project inside a workspace folder when it's created." The CLI covers strictly more surface (billing, backups, extensions, developer apps, Help Center search, settings, multi-account) — the MCP tools concentrate on the task/project collaboration domain.

## How instructions are distributed (measured)

Measured from source on 2026-11-19 (`Doist/todoist-mcp@main`, `Doist/todoist-cli@main`):

| Instruction layer | Size | Content |
|---|---|---|
| MCP tool descriptions (47 of 48 tools extracted) | **~1,496 words total, avg ~32 words per tool, range 8–68** | What the tool does, when to prefer it, and cross-references to sibling tools ("for 'what did I complete', use find-activity"; "use get-project-health afterward") |
| MCP parameter schema descriptions | e.g. `add-tasks`: 13 fields, **~179 words** | Semantics the model needs to fill arguments correctly (dueString natural language, deadlineDate immovable, p1–p4 mapping, responsibleUser forms) |
| MCP server `instructions` field | **684 words** | Cross-tool routing only; explicitly excludes per-tool usage |
| SKILL.md body | **~6,034 words / 497 lines / 42 KB**, single file | Core patterns, shared flags, auth/scope matrix, multi-user, references (`name`/`id:`/URL), a catalog of command families with examples, agent-hygiene rules |
| SKILL.md frontmatter description | ~48 words | The only always-advertised part of the skill |
| `td --help` | ~350 words | Command tree + global flags, plus a literal "Note for AI/LLM agents: Use 'td task add' (not 'td add') to create tasks with structured flags." |
| `td <command> --help` | e.g. `td task --help` ~145 words | Subcommands, flags, usage examples |
| `td --help --json` | ~200 KB machine-readable command tree | Structured command tree for programmatic discovery (documented in the SKILL.md) |

Notable distribution choices:

- **Both surfaces embed behavioral guidance at the point of use.** MCP tool descriptions carry routing hints; the CLI's root help addresses AI agents directly.
- **The SKILL.md is generated, not hand-copied.** Its content lives in `todoist-cli/src/lib/skills/content.ts` (~6,000-word template); `scripts/sync-skill.js` regenerates `skills/todoist-cli/SKILL.md` from the build, and CI (`npm run check:skill-sync`) fails if the checked-in file drifts from the source. One source of truth, machine-enforced sync — the two surfaces (MCP instructions, CLI skill) remain separately authored, but the skill itself cannot drift from the CLI that ships it.
- **`td skill install` also auto-maintains the skill:** "When updating the CLI, installed skills are updated automatically" (a `refresh-on-upgrade` module exists in `src/lib/skills/`).

## What the pairing buys, and what it costs

Buys (all evidenced by Doist's own placement and the mechanics above):

- **Context economy.** The MCP path puts 48 tool definitions plus descriptions and the server instructions into every session's context up front (~2,200 words of guidance before any call). The CLI path advertises only the ~48-word skill description until the task matches; the 6,000-word body loads once on activation, and per-command detail is pulled via `td <command> --help` only when that command is needed. The SKILL.md leans on this deliberately: "Run `td <command> --help` for available subcommands, flags, and usage examples" is its first core pattern.
- **Reach.** Works in any agent with a shell, including ones with no MCP support at all; the `universal` install target (`~/.agents/`) is explicitly "compatible with Amp, OpenCode, and other agents that read from `~/.agents/`". This is Doist's stated positioning for the pairing: "Give your coding agent the CLIs… installable skills for Claude Code, Codex, Cursor, Gemini, and more."
- **Agent-grade affordances in the CLI itself:** `--json`/`--ndjson`/`--ids-only` output envelopes, `--dry-run` before mutations, `--yes` gating for destructive commands, `--progress-jsonl`, machine-readable `--help --json`, `td auth login --read-only`.
- **Install friction is one command per agent** (`td skill install claude-code`), auto-updated with the CLI — versus MCP config, which needs per-client server setup (or OAuth in supported clients) and, per the help article's warning, is easy to duplicate ("Add the server only once… a duplicate entry can cause sign-in loops").
- **Terminal humans get the same binary** — the skill rides a product that exists for its own sake, not an agent-only artifact.

Costs and losses:

- **Requires shell access and local trust**; hosted chat clients (Claude Desktop, ChatGPT) can't use it at all — there the MCP surface is the only option.
- **Two parallel instruction surfaces to keep consistent.** Behavioral rules appear twice in independently authored places (e.g. "reschedule preserves recurrence" is both an MCP `instructions` rule and a documented behavior of `td task reschedule`; "batch up to 25" is both an MCP batch limit and a help-article tip). The skill-sync CI covers only skill↔CLI, not MCP↔CLI.
- **The skill is a large single file** (42 KB, no progressive `references/` split), so full activation is a heavier context hit than any single MCP tool description.

## Sources

Primary sources checked 2026-11-19. Sizes and word counts were measured from the repository files at `main` on that date; exact figures will drift as Doist iterates (the SKILL.md was ~400 lines in mid-2026, now 497).

1. **Doist/todoist-mcp** (formerly `Doist/todoist-ai`; npm `@doist/todoist-mcp`): [README](https://github.com/Doist/todoist-mcp) — hosted URL, per-client setup, plugin route, "small set of tools that enable complete workflows" goal.
2. **Tool design guidelines:** [docs/tool-design.md](https://github.com/Doist/todoist-mcp/blob/main/docs/tool-design.md) — workflow-over-API philosophy, batch operations, `delete-object`, rich responses, OpenAI `search`/`fetch` exception.
3. **Tool inventory and descriptions:** `src/tools/*.ts` at `main` — 48 non-test tool files; description word counts extracted programmatically for 47 of them (total ~1,496, avg ~32, range 8–68); `add-tasks` parameter descriptions ~179 words across 13 fields.
4. **Server instructions:** `src/mcp-server.ts` — 684-word `instructions` string passed to `new McpServer(...)`, including the explicit statement on division of labor between tool descriptions and the instructions section.
5. **Prompt and resource:** `src/prompts/productivity-analysis.ts` (MCP prompt with period/focus args) and `src/mcp-apps/resources.ts` (task-list HTML app resource).
6. **Plugin packaging:** `plugins/todoist/.claude-plugin/plugin.json` (v17.0.0) and `plugins/todoist/.mcp.json` (points only at `https://ai.todoist.net/mcp`) — the plugin carries no skill or instructions of its own.
7. **Doist/todoist-cli** (npm `@todoist/cli`, formerly `@doist/todoist-cli`): [README](https://github.com/Doist/todoist-cli) — `td skill install` targets, install locations, auto-update on CLI update; `.agents/skills` dev-skill distinction checked via repo listings.
8. **SKILL.md:** [skills/todoist-cli/SKILL.md](https://github.com/Doist/todoist-cli/blob/main/skills/todoist-cli/SKILL.md) at `main` — 497 lines / ~6,034 words / 42,228 bytes; frontmatter `name`, `description`, `compatibility`, `license`, `metadata`; zero MCP mentions.
9. **Skill generation and sync:** `src/lib/skills/content.ts` (skill text as a single template), `scripts/sync-skill.js` (regenerates SKILL.md from the build), `scripts/check-skill-sync.js` + CI (fails on drift); `src/lib/skills/refresh-on-upgrade.ts` (updates installed skills on CLI upgrade).
10. **CLI help text, measured by installing `@todoist/cli` from npm (v-latest at 2026-11-19):** `td --help` ~350 words including the AI-agent note; `td task --help` ~145 words with examples; `td --help --json` ~200 KB.
11. **Developer hub:** [developer.todoist.com](https://developer.todoist.com/) — "AI agents welcome… a personal assistant using MCP or a coding agent in your terminal"; hosted MCP URLs for Todoist/Comms/Automations; CLIs positioned for coding agents with skills.
12. **Help article:** [Use Todoist in Claude Code](https://www.todoist.com/help/articles/use-todoist-with-claude-code-cli-and-mcp-b1USJ4HB3) (updated 2026-11-11) — the two paths as alternatives with equal stated capabilities; read-only auth tip; batch-25 and reschedule tips; duplicate-server warning; connector as the recommended no-Claude-Code path.
13. **CLI product page:** [todoist.com/cli](https://www.todoist.com/cli) — CLI positioned "for humans and agents"; "Install a maintained skill… instead of stitching together your own setup."
14. **Agent Skills spec:** [agentskills.io specification](https://agentskills.io/specification) — SKILL.md `name`/`description` frontmatter with description-driven progressive disclosure is the mechanism behind the skill's context economy; `compatibility`, `license`, `metadata` are extensions Doist added beyond the required fields.

### Unverified / follow-up checks

- **Word counts are point-in-time** (`main` on 2026-11-19) and two-thirds of them come from generated/npm artifacts; re-measure before quoting exact numbers in a durable doc.
- One of the 48 tool files did not match the extraction pattern (description built from a variable/constant), so tool-description totals are ~±30 words.
- Whether any MCP client actually surfaces the 684-word server `instructions` varies by host; this is the same client-support caveat documented for Blueprint in `docs/research/research-mcp-skill-installation-2026-11-08.md` (Codex explicit; Claude Code/OpenCode unverified there). Doist putting routing rules *also* inside individual tool descriptions hedges that.
- Doist has not (in sources checked) published a first-party essay on *why* the pairing exists; the buys/costs above are inferred from their placement statements, the mechanics of each surface, and the help article's framing. The two repo `AGENTS.md`/`docs/agents.md` files describe Doist's internal development-agent setup, not their shipped product rationale, and were not treated as product statements.
- Comms (`tdc`) and Automations (`tda`) CLIs reuse the same skill-install pattern per the developer hub; not independently verified.
