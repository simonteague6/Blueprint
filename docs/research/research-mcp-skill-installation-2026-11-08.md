# Installing Blueprint’s local MCP server and companion skill across clients

**Research date:** 2026-11-08  
**Scope:** Issue #15, “MCP server and skill installation across clients.” The issue asks for client-specific install/configuration details, instruction mechanisms, MCP fallback surfaces, and a practical README path. The issue was read with `gh issue view 15 --repo simonteague6/blueprint`; it was not edited or commented on. No repository files were changed.

## Executive recommendation

Ship one local MCP server using **stdio** as the baseline, and one portable Agent Skills `SKILL.md` directory in the repository. Write a short README with copyable commands/config fragments for each host. Use each host’s native skills location; do not assume a skill installs through MCP. For convenient one-click Claude Desktop installs, separately package the server as a `.mcpb` Desktop Extension. In the skill, describe explicit read/plan/consent-before-write behavior and avoid implying that instructions technically enforce consent.

For Blueprint’s architecture, the portable `.agents/skills/blueprint/SKILL.md` is a useful source location: Codex discovers it natively, OpenCode discovers `.agents/skills`, and Claude Code supports Agent Skills under `.claude/skills` (or can read AGENTS instructions). For Claude Code’s general-purpose user installation, README can copy/link into `~/.claude/skills/blueprint/`. Claude Desktop’s extension packaging does not, from sources checked, guarantee that ordinary local SKILL.md skills are imported into Desktop chat; describe its desktop extension workflow as server installation and document the skill separately where supported. **Do not promise parity of automatic skill activation in Claude Desktop.**

## Per-client comparison

| Client | Local MCP config / install | Local transport and values | Companion instructions / skill location | Activation and caveats |
|---|---|---|---|---|
| **OpenCode** | CLI: `opencode mcp add` (interactive). Config files: user `~/.config/opencode/opencode.json(c)`; project `opencode.json(c)` or `.opencode/opencode.json(c)`. Example below. | Config supports `type: "local"` with `command` array, `environment` map; remote type supports HTTP. Use local stdio for Blueprint. | Portable skills auto-discovered from `.agents/skills/<id>/SKILL.md` (project) and `~/.agents/skills`; native `.opencode/skills`; compatibility locations `.claude/skills`. `AGENTS.md` gives persistent project instructions. | Skills with descriptions are advertised in model context; model can load them when relevant, and user can request `@skill-id`. Agent must have skill permission. Not hard enforcement. |
| **Claude Code** | CLI: `claude mcp add --scope user blueprint -- <command> [args]`; project scope saves `.mcp.json`; `claude mcp add-json` also supported. User/local/project scopes; `.mcp.json` project approval may require trust. | Stdio with `--transport stdio`, `--env KEY=value`; HTTP supported through `--transport http NAME URL`, including auth headers. | Skills: `~/.claude/skills/<name>/SKILL.md` personal; `.claude/skills/<name>/SKILL.md` project; also Agent Skills standard. `CLAUDE.md` / `AGENTS.md` for always-on instructions. | Skills can auto-trigger based on description or explicit `/skill-name`; `disable-model-invocation: true` opts out of automatic invocation. CLAUDE.md loads at startup. Claude Code reads AGENTS.md by default only if no CLAUDE.md/local equivalent in working-directory ancestry (configurable). |
| **Claude Desktop** | Desktop UI MCP settings or edit config on macOS `~/Library/Application Support/Claude/claude_desktop_config.json`; Windows `%APPDATA%\Claude\claude_desktop_config.json`; Linux `~/.config/Claude/claude_desktop_config.json` (legacy/setup documentation). JSON wrapper `{"mcpServers":{...}}`. | Local stdio command/args/env; custom local servers can be packaged as `.mcpb` Desktop Extensions and installed via Settings → Desktop app → Extensions → Advanced settings → Install Extension. Extension directory offers one-click installs. Current Desktop UI supports local MCP server management. | Claude Desktop Extensions package a server, config UI, dependencies and permissions; `.mcpb` is not itself the Agent Skills standard. Current sources do not establish a universal user-level local `SKILL.md` discovery location for Claude Desktop chat. Cowork/Claude account skills are a distinct mechanism; avoid claiming desktop-extension install installs a local skill. | Server tools become available after install/restart or extension enablement. Extension actions configurable via UI. **Skill auto-activation in standard Claude Desktop not verified from the sources consulted.** |
| **Codex CLI** | CLI: `codex mcp add <name> -- <command> [args]`; configure `~/.codex/config.toml`; trusted project config `.codex/config.toml`. Shared with Codex IDE and ChatGPT desktop. | Stdio `command`, `args`, `env`/`env_vars`; Streamable HTTP via `url`, bearer/OAuth/header options. | Agent Skills: `.agents/skills/<name>/SKILL.md` in repo, `~/.agents/skills/<name>/SKILL.md` user; `AGENTS.md` project instructions (ancestor discovery). | Skill description is in initial list; Codex may implicitly invoke when task matches, or user explicitly invokes via `$skill-name` / `/skills`. `allow_implicit_invocation: false` disables implicit invocation in `agents/openai.yaml`. |

## Configuration examples

### OpenCode

Document current CLI and JSON config alternatives. Local server config (current documented schema):

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "blueprint": {
        "type": "local",
        "command": ["blueprint-mcp"],
        "environment": { "BLUEPRINT_HOME": "{env:BLUEPRINT_HOME}" },
        "enabled": true
      }
    }
  }
}
```

Substitute the actual executable/args and env names; environment variable substitution in config uses `{env:NAME}`. Global MCP configuration can be shared across projects. `opencode mcp add` is the easiest user route, but exact prompts/options may evolve; verify against the current CLI help when publishing.

### Claude Code

```sh
claude mcp add --scope user --transport stdio blueprint -- blueprint-mcp
```

Environment example:

```sh
claude mcp add --scope user --env BLUEPRINT_HOME="$HOME/Blueprint" blueprint -- blueprint-mcp
```

Project-shared configuration is `.mcp.json` with an `mcpServers` wrapper:

```json
{
  "mcpServers": {
    "blueprint": {
      "type": "stdio",
      "command": "blueprint-mcp",
      "args": [],
      "env": { "BLUEPRINT_HOME": "${BLUEPRINT_HOME}" }
    }
  }
}
```

Use `claude mcp list` / `claude mcp get blueprint` to verify. `--` separates Claude CLI flags from server command and arguments. HTTP configuration is `claude mcp add --transport http blueprint https://…`; local Blueprint should generally use stdio.

### Claude Desktop

Legacy/macOS JSON example (absolute executable path is advisable in GUI environments):

```json
{
  "mcpServers": {
    "blueprint": {
      "command": "/absolute/path/to/blueprint-mcp",
      "args": [],
      "env": { "BLUEPRINT_HOME": "/absolute/path/to/data" }
    }
  }
}
```

Restart Desktop after editing config. Prefer Desktop Extensions `.mcpb` for broad distribution because they bundle runtime/dependencies and expose configuration through the application UI. Desktop Extension manifest and packaging details belong to the official MCPB repository; verify manifest compatibility before release.

### Codex CLI

```sh
codex mcp add blueprint -- blueprint-mcp
```

Equivalent TOML:

```toml
[mcp_servers.blueprint]
command = "blueprint-mcp"
args = []

[mcp_servers.blueprint.env]
BLUEPRINT_HOME = "/absolute/path/to/data"
```

Server registration in TOML uses `[mcp_servers.<name>]`; environment can be passed using `env` or allowed/forwarded with `env_vars`. For current CLI flags, `codex mcp --help` / `codex mcp add --help` is the safe point-of-use check.

## Skills and instruction mechanisms

### Agent Skills standard

A skill is a directory with required `SKILL.md`, YAML frontmatter (`name`, `description`) and Markdown instructions, optionally with scripts/references/assets. The description should indicate what it does and when relevant. Hosts generally use progressive disclosure: metadata advertised first, full skill read after activation. This is the best common denominator for procedural learning-agent guidance.

Suggested package layout:

```text
.agents/skills/blueprint/
  SKILL.md
  references/consent-and-planning.md
```

Because host-specific skill discovery varies, README should not claim that one directory is magically discovered everywhere. Offer explicit install/copy instructions, and preserve the same skill content rather than maintaining divergent versions.

### OpenCode specifics

OpenCode searches global `~/.config/opencode/skills`, `~/.claude/skills`, `~/.agents/skills`, project `.opencode/skills`, `.claude/skills`, `.agents/skills`. `AGENTS.md` and configured `instructions` support always-loaded project context. Skills must have a useful description to be advertised. Model can decide to call skill tool; explicit `@skill-id` works. There is config support for local paths and HTTP skills catalogs.

### Claude Code specifics

Claude Code skills support standard frontmatter plus extension fields: `disable-model-invocation`, `user-invocable`, allowed tools, paths, etc. Personal skill directory `~/.claude/skills`; project `.claude/skills`; enterprise/deployment and plugin sources also exist. Claude automatically chooses relevant skills based on description; user invokes `/name`. CLAUDE.md is always-loaded project/user guidance (not a skill); `AGENTS.md` is supported, subject to selection/configuration described above. Skill instructions are behavioral guidance, not permission enforcement.

Claude Desktop Extensions are MCP server bundles, not the Claude Code skill filesystem. Claude desktop/cowork skill features may involve account-synced skills, which are separate from local CLI skill installation. **Not verified:** local `~/.claude/skills` files being loaded by ordinary Claude Desktop chat sessions.

### Codex CLI specifics

Codex scans `.agents/skills` from current working directory through repository root, and `~/.agents/skills` for user skills. Each skill requires `SKILL.md` with `name` and `description`. It can infer activation from task description, but users can invoke via `$skill` or `/skills`. Optional `agents/openai.yaml` can set display metadata and `policy.allow_implicit_invocation: false`. `AGENTS.md` supplies project instructions, not the same as a task skill.

### Claude Desktop specifics

Use Desktop Extensions for local MCP packaging, not as an assertion that a skill is installed. `.mcpb` installs through Settings → Desktop app → Extensions (or older Settings → Extensions), Advanced settings, Install Extension. Extensions can declare configuration fields and sensitive settings; Desktop encrypts sensitive values through OS credential storage. Desktop extension distribution can be through the Claude extension directory or sharing the package. The official Desktop extension documentation does not establish support for SKILL.md as a companion skill in ordinary desktop conversations; **unverified**.

## Client-agnostic MCP fallbacks

- **Server `instructions` field:** Server may return server-wide guidance during initialization. Codex explicitly reads and uses MCP `instructions` as guidance alongside tools, recommending first 512 characters self-contained. Claude Code documentation establishes MCP connections and tool/prompt/resource use, but this research did not find an equally explicit assurance that it injects initialization `instructions` into model context. OpenCode likewise unverified. Treat `instructions` as beneficial-but-not-sufficient, not a replacement for skill installation.
- **MCP Prompts:** Protocol prompts are user-controlled templates, explicitly invoked, generally surfaced through a prompt picker or slash-command-like UI if the client implements it. Claude Code exposes server prompts as `/mcp__<server>__<prompt>`-style commands (the official MCP docs page has prompt invocation details). Client support/surface is host-specific; do not assume all clients list MCP prompts. OpenCode/Codex prompt surfaces not verified here.
- **MCP Resources:** Resources are application-controlled context/data; hosts can browse, select, or automatically retrieve them. Protocol does not require the host to surface them in any particular UI or automatically inject them. Better fit for reference data than behavioral workflow policy.
- **Tools:** Tool descriptions and schemas help guide agent behavior but are not workflow enforcement. Put hard safety in server-side authorization/validation and tool design; a companion skill should explain consent and sequencing but cannot enforce it alone.

Therefore, build behavior across layers: (1) companion skill for plan/retrieval workflow, (2) concise server initialization instructions for universal reminder, (3) prompt template such as `plan-learning-session` for explicit start, (4) server-side write API requiring explicit user-authorized parameters or user confirmation where appropriate. MCP features depend on client support.

## Cross-client installers and registries

- **MCP Registry:** The official MCP Registry is a registry/catalog for server metadata and discovery, not a universal cross-client installer that configures arbitrary user machines. It may help discovery, but it does not remove client-specific install/config requirements. Check registry publication docs and current client integrations before making it the README’s sole route.
- **Claude Desktop Extensions / MCPB:** Most concrete easy-install route for Claude Desktop. `.mcpb` package plus manifest; directory distribution and private package installation are officially documented.
- **Codex plugin directory:** OpenAI describes plugins as a distribution mechanism for reusable skills plus optional MCP connections; suitable future distribution route, but a packaged plugin install may exceed a short first-run README and does not automatically serve other clients.
- **OpenCode skills catalogs:** OpenCode supports HTTP skill catalogs and local paths, but this covers skills, not necessarily MCP server installation across all hosts.
- **Skills CLI / `skills` registries:** The Agent Skills standard describes format, and Codex documents `$skill-installer`; this is not a guarantee of one universal installer across OpenCode, Claude Code, Desktop and Codex. **Unverified:** a single current cross-client skills CLI/registry that reliably installs into all four clients. Avoid recommending one as universal without testing supported host matrix.

## Short “install for anyone” README path

1. **Prerequisites:** state supported OS, local database/data-directory behavior, install runtime or use an executable/bundled distribution. Give a single tested server command and explain local data is stored where.
2. **Install the server once:** provide one platform-appropriate package command or downloadable signed binary. If source-based: clone/install package and verify `blueprint-mcp --version`. Keep stdio server logs on stderr, never stdout.
3. **Choose one client:** four short tabs/sections with the verified one-line CLI command or UI path. Show `stdio` executable, args, env variables, and where persistent/shared config goes. Include one JSON/TOML sample each only where necessary.
4. **Install companion skill:** copy `SKILL.md` to one per-client location, or provide commands to install the same source in `.agents/skills/blueprint` for Codex/OpenCode and `.claude/skills/blueprint` for Claude Code. For Desktop, describe separately: local `.mcpb` installs server; its skill mechanism is unverified, so use a provided prompt/instructions fallback and do not imply MCPB installs skill text.
5. **First run:** start/restart client; verify MCP status and ask a smoke-test question. Tell user explicit invocation syntax (`/blueprint` for Claude Code, `$blueprint` for Codex, `@blueprint` OpenCode) and that automatic activation depends on skill description/client.
6. **Safety and data:** explain consent-before-write behavioral instruction versus actual enforcement. Keep write tools separate or require explicit confirmation server-side. Provide uninstall/reset instructions and data backup location.
7. **Avoid “paste this into your agent” flow:** not needed. The README can offer copyable commands and config only.

## Evidence and source notes

All claims below were checked against official/primary documentation on 2026-11-08. Documentation evolves rapidly; mark command details version-sensitive and validate the final README against current CLI `--help` and an actual install on each supported OS. The precise environment/path requirements depend on the Blueprint executable and must be decided by the project.

1. **OpenCode MCP/config/skills docs:** [MCP servers](https://opencode.ai/docs/mcp-servers/), [Config](https://opencode.ai/docs/config/), [Skills](https://opencode.ai/docs/skills/), [Instructions](https://opencode.ai/docs/instructions/). Official site pages were queried; MCP endpoint resolved to `/docs/mcp-servers/` (not `/docs/mcp/`). Config format JSON/JSONC; project/global locations; server object/CLI; skill discovery and invocation.
2. **Claude Code MCP:** [Connect Claude Code to tools via MCP](https://code.claude.com/docs/en/mcp). Includes `claude mcp add`, transport types, env, scopes, config and verification.
3. **Claude Code memory/instructions:** [How Claude remembers your project](https://code.claude.com/docs/en/memory). CLAUDE.md/AGENTS.md discovery and load behavior.
4. **Claude Code skills:** [Extend Claude with skills](https://code.claude.com/docs/en/skills). Standard format, install locations, automatic relevance / explicit slash invocation, options and caveats.
5. **Claude Desktop local MCP and extensions:** [Getting Started with Local MCP Servers on Claude Desktop](https://support.claude.com/en/articles/10949351-getting-started-with-claude-desktop), official Anthropic help center; path examples from the protocol quickstart also: [Build an MCP server](https://modelcontextprotocol.io/docs/develop/build-server). Desktop extension locations/install flow, `.mcpb`, local MCP config paths and JSON.
6. **MCPB package repository:** [anthropics/mcpb](https://github.com/anthropics/mcpb) (official extension packaging implementation/spec).
7. **Codex MCP:** [OpenAI Codex MCP docs](https://developers.openai.com/codex/extend/mcp) (CLI, shared config, transports, config options, `instructions` field).
8. **Codex skills:** [Build skills](https://developers.openai.com/codex/build-skills), including local locations, invocation, optional metadata and plugins.
9. **Agent Skills standard:** [Specification](https://agentskills.io/specification), frontmatter, directory layout, description-driven activation, progressive disclosure.
10. **MCP concepts:** [Understanding MCP servers](https://modelcontextprotocol.io/docs/learn/server-concepts), official protocol docs; tools/resources/prompts and interaction control.
11. **MCP Inspector:** [Inspector](https://modelcontextprotocol.io/docs/tools/inspector), useful for smoke testing a server independently of a target client.
12. **Ticket:** [Issue #15](https://github.com/simonteague6/blueprint/issues/15), read locally via `gh`; question and scope as stated above.

### Unverified / follow-up checks

- Current `opencode mcp add` syntax/options vary by OpenCode release; confirm with the installed version’s `opencode mcp add --help` before publishing exact command.
- Confirm current Claude Desktop HTTP transport support if Blueprint ever offers HTTP; local stdio is better supported by the checked local-server/extension documentation.
- Ordinary Claude Desktop chat’s local `SKILL.md` discovery/invocation is not established by sources reviewed. Treat as unsupported until verified with current docs/product test.
- MCP initialization `instructions` support in Claude Code and OpenCode was not found explicitly in the consulted docs; Codex support is explicit.
- A single cross-client Agent Skills registry/installer is not verified. Codex has `$skill-installer`, OpenCode catalogs, and Claude has skill/plugin distribution, but those are distinct mechanisms.
- Whether the local Blueprint server can safely bundle/install dependencies without developer tooling depends on implementation and platform release strategy.
