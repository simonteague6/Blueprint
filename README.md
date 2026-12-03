# Blueprint

Blueprint preserves a learner's learning direction and self-reported knowledge: career direction,
goals, commitments, resources, and proficiency. It runs as a local web app and as a local MCP server
your agent can connect to.

## Requirements

- **Node.js `^22.18 || ^24.11 || >=26`**. Run `node --version` before anything else.
- macOS, Linux, or Windows. The install surface below was executed on Linux; see
  [Verified and unverified](#verified-and-unverified).

The first command can fail without a supported Node release. Blueprint declares that range in
`package.json`, ships native SQLite binaries only for those releases, and uses Node APIs those lines
provide. An older Node may install the package with a warning and then fail when the backend starts,
or refuse it outright. Install a supported release with your version manager (`fnm`, `nvm`, Volta,
mise, or the Node installer), reopen the shell, and check `node --version` again.

## Quick start

Try it without installing:

```sh
npx @simonteague6/blueprint serve
```

`serve` starts the backend in the background, prints its URL, and exits. Open that URL, and stop it
when you are done with `npx @simonteague6/blueprint stop` (or `blueprint stop` if installed).
The backend stays up when you close the browser tab; only `stop` ends it.

The backend binds loopback only. `--host 0.0.0.0` is accepted solely for containers and prints a
warning to stderr; any other non-loopback address is rejected.

For daily use, install the short command:

```sh
npm i -g @simonteague6/blueprint
blueprint serve
```

Every agent client registers the same stdio entry point: **`blueprint mcp`**. The adapter starts or
reuses the backend, talks MCP over stdio, and exits when the client session ends.

> If you skip the global install, replace `blueprint` with `npx -y @simonteague6/blueprint` in any
> client command below. The global command is simpler and avoids downloading the package on every
> client start.

## Connect your agent

Register one client; you do not need all of them. After registering, restart the client or start a
new session so it opens the MCP connection. `blueprint mcp` is the only command any client needs.

### OpenCode

```sh
opencode mcp add blueprint -- blueprint mcp
```

Add `--global` to make the server available in every OpenCode project; without it the entry goes in
the current project's `opencode.json`. To edit configuration by hand, add this to `opencode.json` or
`opencode.jsonc`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "blueprint": {
        "type": "local",
        "command": ["blueprint", "mcp"],
      },
    },
  },
}
```

Check it with `opencode mcp list`, or open OpenCode and inspect `/mcps`. The connection can take a
moment after the background service starts; if the first list says no servers, run it again. Once
connected, ask the agent to call `get_overview` to orient itself.

### Claude Code

```sh
claude mcp add --scope user blueprint -- blueprint mcp
```

`--scope user` makes Blueprint available across your projects. Verify with:

```sh
claude mcp list
```

A healthy entry includes the command and `✔ Connected`. Invoke the companion skill with
`/blueprint`; its tools appear as `mcp__blueprint__*`.

### Claude Desktop

Edit `claude_desktop_config.json` and restart Claude Desktop:

- macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
- Windows: `%APPDATA%\Claude\claude_desktop_config.json`
- Linux: `~/.config/Claude/claude_desktop_config.json`

```json
{
  "mcpServers": {
    "blueprint": {
      "command": "/absolute/path/to/blueprint",
      "args": ["mcp"]
    }
  }
}
```

Use the absolute path. Desktop apps do not reliably inherit your shell `PATH`, so `"blueprint"` may
not be found; run `which blueprint` (macOS/Linux) or `where blueprint` (Windows) and paste the result.
Keep any existing `mcpServers` entries when you merge this in.

**This client was not executed for this release** (it is not installed on the verification machine).
The path and JSON shape come from Anthropic's documentation and remain unverified here. Local
`SKILL.md` discovery in Desktop chat is also unverified; rely on the server's instructions and its
orientation tools there.

### Codex CLI

```sh
codex mcp add blueprint -- blueprint mcp
```

The equivalent `~/.codex/config.toml` entry is:

```toml
[mcp_servers.blueprint]
command = "blueprint"
args = ["mcp"]
```

Verify with `codex mcp list`; the entry should show `enabled`. Invoke the skill with `$blueprint`.

## Install the companion skill

The companion skill is a thin router: it orients the agent to Blueprint and points at the full agent
manual, which the installed CLI prints with `blueprint --skill`. One skill serves every
skills-capable agent, and one command installs it:

```sh
npx skills add simonteague6/blueprint
```

The repository is the skill package. `npx skills add` reads `skills/blueprint/SKILL.md` from it, so
there is no separate skill repository and no publish step. The `skills/` directory is the source; the
installed copy goes in your agent's own skills directory. Edit the source in the repository, not an
installed copy, and reinstall to pick up a change.

The skill checks for the CLI. When `blueprint --version` fails, it offers the bootstrap and waits for
the learner's confirmation:

```sh
npm install -g @simonteague6/blueprint
```

### Copy the skill without npx

OpenCode and Codex read installed skills from `.agents/skills`:

- OpenCode discovers the project's `.agents/skills` and the user-level `~/.agents/skills`.
- Codex discovers the repository's `.agents/skills` and the user-level `~/.agents/skills`.

To install it for every project, copy the skill directory to `~/.agents/skills/blueprint/` (run
these from the repository root):

```sh
mkdir -p ~/.agents/skills
cp -R skills/blueprint ~/.agents/skills/blueprint
```

Claude Code reads personal skills from `~/.claude/skills/`, so give it its own copy at
`~/.claude/skills/blueprint/` (or a symlink):

```sh
mkdir -p ~/.claude/skills
cp -R skills/blueprint ~/.claude/skills/blueprint
```

```sh
# Alternative: keep one source and link it.
ln -s "$PWD/skills/blueprint" ~/.claude/skills/blueprint
```

Automatic activation depends on the client matching the skill description; explicit invocation
syntax is `/blueprint` in Claude Code, `@blueprint` in OpenCode, and `$blueprint` in Codex.

A client without a skill still gets the server's own fallback: the instructions preamble on
initialization and the read-only orientation tools. Those are orientation, not the full manual.

## Smoke test

After registering, run this once to prove the connection is real:

1. Start the backend and note the data directory you expect:

   ```sh
   blueprint serve
   ```

2. Restart the client, or start a new session.

3. List MCP servers with the client you registered:

   ```sh
   opencode mcp list    # OpenCode
   claude mcp list      # Claude Code
   codex mcp list       # Codex CLI
   ```

   Blueprint must appear connected. This is the same initialize and tools-list check the automated
   test runs; if the first attempt says no servers, run it again after the background service
   connects.

4. Ask the agent to call `get_overview` and confirm it returns your career direction, goals, and
   commitments.

5. Stop the backend when finished:

   ```sh
   blueprint stop
   ```

The repository automates the same anchor: `npm test` includes `tests/install-surface.test.ts`, which
asserts that `skills/blueprint/SKILL.md` exists with valid `name`/`description` frontmatter
and that the documented `blueprint mcp` entry point completes a real MCP initialize and tools-list
handshake with `get_overview` listed. The README and that test use the same paths and command.

## Consent, behavior, and enforcement

The skill and the server's instructions ask the agent to read first, propose changes in plain
language, and wait for your agreement before writing. That is **agent behavior**, not a hard
constraint: nothing in the current server can prove that you approved a particular change, and MCP
itself has no standard "a human approved this exact write" primitive. A client's tool-permission
prompt is policy from that client, not approval recorded by Blueprint.

Server-side enforcement is a separate layer. The current MCP surface has read tools and one writer,
`apply_changes`, which validates, checks freshness, and commits a batch atomically. Even then, the
server can enforce data integrity but cannot prove consent. Treat the propose-and-agree rule as
something a well-behaved agent follows, not a guarantee.

## Data location

One dataset lives in the OS-standard per-user application-data directory:

| Platform | Default data directory                        |
| -------- | --------------------------------------------- |
| macOS    | `~/Library/Application Support/Blueprint/`    |
| Linux    | `${XDG_DATA_HOME:-~/.local/share}/blueprint/` |
| Windows  | `%APPDATA%\Blueprint\`                        |

Inside it are `blueprint.db` (the dataset), `backend.json` (the single-owner record), and
`logs/backend.log`; `backups/` appears after the first backup. Pass `--data-dir <path>` to move the
whole directory, for example `blueprint serve --data-dir ~/blueprint-data`; agent commands can use
the same flag. A data directory is one dataset: `--data-dir` relocates it, it does not create learner
profiles.

Persistent data lives outside the npm install and npm cache, so updating the package, reinstalling
it, or clearing the npm cache does not touch it. Deleting the package does not delete the data;
remove the directory explicitly when you want it gone.

## Backups and restore

`blueprint backup` and `blueprint restore <file>` are the safe routes. `backup` takes a verified
snapshot of the dataset and writes it to `backups/` inside the data directory, without stopping the
backend. `restore` checks a backup before replacing anything, saves the current dataset as a
`pre-restore-*.db` backup in `backups/`, stops the backend, and swaps the verified file into place.
It always ends with the backend stopped. A backup from an older Blueprint version is upgraded at the
next start.

`backup` also works with the backend stopped, and leaves it as it found it. `--file <path>` writes a
backup somewhere else, such as another disk, and refuses an existing file rather than overwriting it.

With the backend stopped, copying `blueprint.db` from the data directory is also a valid backup and
needs no Blueprint command. A hand-made copy is not verified, so `blueprint restore` checks it
before use. The dataset is an ordinary SQLite file: `sqlite3 <file> .dump` reads the data out, with
`<file>` set to `blueprint.db` or a backup, and that path does not wait on a Blueprint feature.

To land a second dataset beside the live one, point `--data-dir` at a fresh folder and restore the
backup there:

```sh
blueprint restore backup-20261202-090000.db --data-dir ~/blueprint-second
```

That is guidance, not a mode. The restore writes a separate dataset, and the live dataset and the
backup file stay untouched.

## Uninstall

1. Stop the backend:

   ```sh
   blueprint stop
   ```

2. Remove the client registration:

   ```sh
   claude mcp remove --scope user blueprint
   codex mcp remove blueprint
   ```

   OpenCode has no remove subcommand: delete the `blueprint` entry from `opencode.json(c)` (project
   or global, wherever you added it). For Claude Desktop, delete the `blueprint` object from
   `claude_desktop_config.json` and restart it.

3. Remove skill copies you installed:

   ```sh
   rm -rf ~/.claude/skills/blueprint ~/.agents/skills/blueprint
   ```

4. Remove the package:

   ```sh
   npm uninstall -g @simonteague6/blueprint
   ```

5. Remove the data directory for your platform:

   ```sh
   # macOS
   rm -rf "$HOME/Library/Application Support/Blueprint"

   # Linux
   rm -rf "${XDG_DATA_HOME:-$HOME/.local/share}/blueprint"
   ```

   ```powershell
   # Windows PowerShell
   Remove-Item -Recurse -Force "$env:APPDATA\Blueprint"
   ```

   This deletes the dataset permanently. Copy `blueprint.db` elsewhere first if you might return to
   it.

## Verified and unverified

Verified on 2026-11-22 on Linux with Node 26.13.1, using a packed tarball installed into an isolated
temporary prefix and isolated client configuration:

- `npm pack`, a temporary-prefix global install, and `blueprint --version` (a real `blueprint` bin
  symlink was created).
- The MCP handshake through `blueprint mcp`: initialize, tools-list containing `get_overview`, and
  the companion skill file/frontmatter anchor.
- OpenCode 2.3.2: `opencode mcp add blueprint -- <bin> mcp` wrote the expected `opencode.json`
  (`mcp.servers.blueprint`, `type: "local"`), both project-scope and with `--global`, and
  `opencode mcp list` reported `✓ blueprint connected` once the background service finished
  connecting.
- Claude Code 2.1.330: `claude mcp add --scope user blueprint -- <bin> mcp` wrote the user config,
  and `claude mcp list` reported `blueprint ... ✔ Connected`.
- Codex CLI 0.171.0: `codex mcp add blueprint -- <bin> mcp` wrote `[mcp_servers.blueprint]`, and
  `codex mcp list` reported the entry `enabled`.

Unverified:

- **Claude Desktop**: not installed on the verification machine. Its settings paths, JSON shape,
  restart step, and local skill discovery were not executed. Treat that section as documentation,
  not a tested path.
- **`instructions` field consumption** by Claude Code and OpenCode: the field is sent, but only Codex
  documents using it. Claude Code's and OpenCode's handling is unverified.
- **macOS and Windows**: all executed checks were on Linux. Native SQLite ships prebuilt binaries for
  the advertised platforms, but the install and client paths were not run there.
- **Public npm registry**: the package was not published at verification time. The packed tarball
  installed the same bin and was exercised through every check above; fetching it with `npx` from the
  public registry was not executed.

## Optional: Docker development

Docker is only an optional development environment and is not needed for ordinary use or for any
client above. See [docs/docker.md](docs/docker.md) for the container workflow and its explicitly
mounted data volume.
