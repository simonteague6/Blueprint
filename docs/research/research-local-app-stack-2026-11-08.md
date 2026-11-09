# Blueprint local-app stack research (2026-11-08)

## Executive summary

No candidate is simultaneously the obvious winner for easy MCP-client installation, a durable always-on browser UI, and one shared domain layer. The main architectural constraint is not language: stdio MCP clients launch and own a subprocess per connection/session, so a browser UI cannot reliably depend on that process surviving when the agent session ends. The clean default is an independent localhost UI/backend process, with either a stdio MCP shim talking to it (or directly to its service layer) or Streamable HTTP MCP where host support allows. SQLite WAL allows readers alongside a writer, but still serializes writers; use short transactions, busy timeout/retry, and a single service boundary where practical.

Tentative shortlist for the user to weigh: **Go + embedded SPA** if avoiding Python and delivering a self-contained installation is dominant; **Node/TypeScript + npx** if cross-client MCP compatibility and shared UI/domain implementation outweigh runtime install and process concerns; **Bun/Deno TS binary** as a promising but less-established packaging option, contingent on tested host/runtime compatibility. Go+templ is attractive only if UI scope remains simple outside the graph. Tauri is an app-first option with significantly more distribution ceremony.

## Scope and method

Read GitHub issue 13 with `gh issue view 13 --repo simonteague6/blueprint`; did not modify or comment on it or touch the repo. Evaluated the five issue candidates against official project documentation/specification and official package/repository sources. “Memory footprint” is treated cautiously: no apples-to-apples measurements were found for this app on an M1, and runtime plus UI workload dominates. Thus all relative footprint rankings below are qualitative engineering expectations, not verified benchmarks.

## MCP SDK and process-layout facts

Official MCP SDK tiering (current docs) places **TypeScript and Go at Tier 1; Rust at Tier 2**. The official SDK list says the tiers represent feature completeness, protocol support, and maintenance commitment. Go SDK release 1.7+ supports the 2026-07-28 spec, and its repository reports current compatibility; Rust SDK’s own roadmap says it met Tier 1 requirements and reports 100% conformance but the published current SDK overview still lists Rust Tier 2. This discrepancy may reflect tier list lag: treat Rust’s formal tier as Tier 2 until the official list changes. TypeScript v2 is split into `@modelcontextprotocol/server` / `client`; docs describe v2 as stable at the spec level, but current repository package notes have at times shown prerelease/alpha status. Pin an exact release and verify npm publication stability before choosing it.

**stdio lifecycle is decisive:** MCP’s 2026-07-28 spec says client launches stdio server as subprocess, sends messages on stdin and reads stdout; orderly shutdown closes input and waits, and unexpected termination should trigger restart. Each host owns the process lifetime; multiple agents may create concurrent independent processes. A server started only as stdio therefore cannot be assumed to host a persistent UI. A process can start HTTP/UI alongside stdio, but closing its stdio session may end the process and UI. Reliable patterns:

1. **Two roles, one executable:** `blueprint serve` starts durable local UI + API; agent config runs `blueprint mcp` stdio shim, which connects over loopback to daemon. The shim can also auto-start/ensure the daemon. This is robust but has lifecycle, versioning, and daemon management complexity.
2. **Single stdio child per client:** child serves UI while the agent session lives. Simplest, but UI disappears with client lifecycle and multiple client sessions could contend for ports/start duplicate servers.
3. **Streamable HTTP MCP endpoint on the UI daemon:** persistent server serves browser and MCP clients that support HTTP transport. Users/configuration and auth/Origin/DNS-rebinding protections become more involved; stdio should remain available for clients with local stdio as the normal setup.
4. **Direct stdio access per session to same SQLite file:** no daemon required, but every client process is another DB writer and migrations/schema ownership must be coordinated.

SQLite WAL documentation: readers do not block a writer and a writer does not block readers, but WAL still permits only one writer at a time; WAL relies on shared memory and does not work across network filesystems. SQLite’s official concurrency docs characterize multiple writers as serialized. Thus UI + one or more MCP processes can share a local DB, but transaction contention is real. Prefer one shared service/DB policy, brief writes, `busy_timeout`, idempotent operations, and avoid overlapping migration/startup work. WAL improves read/write coexistence; it does not create multi-writer scalability.

## Candidate assessments

### 1. TypeScript on Node, distributed via npx

- **MCP:** most mature mainstream path, official Tier 1. New TypeScript SDK v2 implements current spec with stdio and Streamable HTTP, and Node is a primary target. Check SDK release/tag details because the v2 package split is recent and migration from v1 is breaking.
- **SQLite:** `better-sqlite3` is mature and synchronous, but a native Node addon (prebuilt binaries commonly available; install can otherwise entail native build/toolchain compatibility). Node’s built-in `node:sqlite` avoids a third-party native addon but was still marked experimental in relevant Node docs/runtime versions, so verify target Node support/stability. `sqlite3` callback library is not a preferred new-project choice. Native addon complicates runtime version and packaging, including npx install.
- **UI/graph:** excellent React/Svelte/Vite ecosystem. Cytoscape.js is a mature interactive graph framework; Sigma.js + Graphology is WebGL-oriented and suitable for larger network rendering; D3 offers highly customizable SVG/canvas/force primitives, more assembly. Any SPA can be served from Node or run in browser; one shared TypeScript domain/validation module is natural.
- **Distribution:** `npx blueprint` is a low-friction first-run when Node/npm are installed, not a standalone app installer. Users lacking Node need install instructions; pinning, npm cache and native module install need handling. Node single-executable-app (SEA) exists, but requires preparing/injecting a Node binary, platform-specific release builds and considerations around native addons; it is not as frictionless as Go/Bun compilation. Homebrew formula for CLI is possible; GUI cask needs upstream prebuilt signed/notarized artifact under Homebrew policy. A raw CLI does not inherently require Gatekeeper workflow like a GUI bundle, though signing/notarization can matter for downloaded binaries.
- **Memory:** likely the largest baseline among compiled/native options in a trivial always-on service, but actual idle RSS depends on Node/V8, loaded deps, DB and UI-serving paths. Not benchmarked for Blueprint; not prohibitive on 8 GB Mac if few processes. npx-per-session could multiply runtime instances.
- **Process fit:** stdio child spawned by each MCP client is straightforward, but one per session means duplicated memory/DB connections. For enduring UI, separate daemon + thin stdio shim is strongest. Streamable HTTP is available from SDK but host support/settings vary. WAL helps read/write concurrency, not concurrent writes.

### 2. Go single binary with embedded SPA (React or Svelte)

- **MCP:** official Go SDK Tier 1 and maintained with Google collaboration. Has stdio, Streamable HTTP, server/client APIs, and current protocol support. Go represents attractive robust alternative to hand-rolled MCP.
- **SQLite:** `modernc.org/sqlite` is a pure-Go/cgo-free SQLite port usable through `database/sql`; no compiler toolchain/native addon requirement, builds into executable. Alternative `mattn/go-sqlite3` is CGo-backed and generally expects a C compiler at build time; can yield native SQLite behavior but complicates cross-builds. Driver maturity/performance trade-offs should be validated for chosen queries and SQLite features.
- **UI/graph:** React or Svelte SPA remains a full web frontend, with all ecosystem graph options above. Go `embed` packages built JS/CSS into executable. Go binary serves static files and API. This yields a single release artifact; frontend and domain types require generated/shared schema contracts or API boundary rather than truly one language domain layer.
- **Distribution:** Go release binaries per OS/architecture are conventional; Homebrew formula can install a CLI binary or build source. Build/test matrix is needed (macOS arm64, Intel if supported, Linux, Windows). Raw binaries can be unsigned; macOS Gatekeeper can warn/block quarantined downloads. For a GUI app bundle/cask, signed/notarized builds are required by Apple/Homebrew policy; a command-line-only binary distributed by direct release/Homebrew formula avoids app-bundle-specific signing path but users may encounter quarantine friction. SPA embedding removes separate asset installation.
- **Memory:** typically expected to be small for a modest Go HTTP server compared with JS runtimes, but this is an unverified qualitative expectation. SPA rendering is in user’s browser and not server RSS; browser/graph complexity is independent.
- **Process fit:** same Go binary can implement modes `serve`, `mcp` and `run` (start local daemon then stdio shim). A Go daemon can serve UI/API/MCP HTTP persistently; stdio clients still get subprocess adapters. Simpler process memory and SQLite library consistency than TS native addon, but requires daemon lifecycle mechanism if UI stays open. A single executable does not mean one OS process across separately launched stdio clients.

### 3. Go + server-rendered templ/htmx; JavaScript only for graph

- **MCP/SQLite/distribution/process:** same as Go option 2, so official Go Tier 1 SDK, pure-Go `modernc.org/sqlite` or CGo driver, release binaries/Homebrew, stdio lifetime/daemon issue, and SQLite WAL writer limits apply.
- **UI:** templ compiles component templates into Go code and supports server rendering; htmx can provide request/fragment interactions without SPA application framework. This avoids an entirely separate JS app for forms/editor/viewer and fits a small CRUD app. The interactive graph still needs JS: Sigma/Graphology if performant network renderer; Cytoscape for rich graph interactions/layout extensions; D3 for custom view. That graph can be a small embedded bundle served by Go. Templ’s own docs present no-JS usage but do not claim complex graph interactions can be server-rendered.
- **Tradeoff:** fewer frontend state layers, but graph interactions and editing node/edge state can become awkward at the boundary. Consider rendering graph view as a JS island with explicit JSON API; don’t force graph functionality into HTMX. Compared to candidate 2, frontend domain validation is less naturally shared with Go unless validation is server-authoritative and clients consume schema/API.
- **Memory:** likely low server footprint, qualitative/unmeasured. Graph rendering happens in browser; JS bundle is still needed for graph.
- **Best fit:** only if initial product has mostly forms, tables and detail views and graph is an isolated interactive visualization. Less ideal if the entire product becomes a rich canvas/editor.

### 4. Bun or Deno compiled single-binary TypeScript

- **MCP:** official TypeScript SDK v2 explicitly targets Node, Bun and Deno, and is Tier 1 as a language SDK. Runtime compatibility is not the same as guaranteed compatibility with every dependency/host/plugin: test SDK adapters, SQLite bindings, subprocess behavior, permissions and built output. A single TS codebase gives same domain/UI model.
- **SQLite:** Bun has built-in `bun:sqlite` and officially documents using it in compiled executables; native runtime implementation avoids addon install and is a strong fit for integrated binary. Deno provides Node-compatible `node:sqlite` API in modern docs and can compile scripts, but exact stability/availability in target Deno version and module support should be confirmed. Third-party Deno WASM SQLite exists, but is a distinct performance/feature trade-off. Bundling external SQLite native addons should be proven on macOS arm64 and other releases before relying on it.
- **UI/graph:** same React/Svelte/Vite SPA and graph-library options as Node. Bun supports `bun build --compile` standalone executable including runtime and imported dependencies; Deno `deno compile` embeds source/dependencies/runtime. The standalone executable can start local HTTP UI and stdio MCP, or daemon/shim. Bun supports TypeScript MCP SDK according to its docs; Deno similarly supports npm package ecosystem to a degree, verify package APIs and compatibility.
- **Distribution:** simpler single executable packaging than Node SEA, but releases still need per-target artifacts and smoke tests. Bun can cross-compile; compile target is runtime/build-specific and producing native addon dependencies could undermine portability. Deno compile produces executable. Homebrew formula or tap can install CLI binary. Binary distribution under macOS Gatekeeper: as with Go, direct unsigned downloaded executables can be blocked/warned; for easy consumer UX use Apple Developer ID signing/notarization, especially for a `.app`/DMG and Homebrew cask. Bun docs show codesign as a step, not that compilation automatically notarizes.
- **Memory:** runtime claims/benchmarks vary by workload. No comparable small MCP+UI idle RSS or M1 result located. Bun’s official release notes report reduced memory in specific server workload tests; do not infer it will beat Node or Go for Blueprint. Deno/Bun binaries contain runtime, but disk size is not RAM footprint. Measure actual release binary under idle and interactive graph workloads.
- **Process fit:** good one-language compromise if binary compatibility works. Could use one compiled executable for separate daemon and stdio modes. `npx` remains an alternative install route for runtime-specific TS users. Ensure each agent doesn’t start redundant daemons. HTTP MCP endpoint can be co-hosted, with required local-origin/security controls.

### 5. Tauri desktop (Rust core + TypeScript UI)

- **MCP:** official Rust SDK is a real, maintained implementation, currently officially listed Tier 2 in MCP SDK docs; its repository roadmap says it now meets Tier 1 requirements and conformance, a documented status mismatch. Rust SDK uses Tokio; stdio and Streamable HTTP are available. Tauri core is Rust, frontend TypeScript, so domain/schema sharing needs generated contracts/JSON Schema or duplicated implementations across language boundary.
- **SQLite:** Rust options include `rusqlite` (SQLite C API, commonly bundled SQLite; C build toolchain/build scripts implications), `sqlx` SQLite (async; compile-time checked query options; SQLite linkage/configuration), or pure-Rust SQLite implementations such as `libsql`/`sqlite` ecosystem where feature compatibility must be checked. Native sqlite bindings can build/bundle per target; cgo is irrelevant but C toolchain and linkage still matter. Rust SQLite specifics and exact Tauri target packaging need proof-of-concept.
- **UI/graph:** Tauri displays web frontend in system WebView; reuse React/Svelte and graph libraries. Strong desktop window/tray/native integration, but unnecessary if browser UI is acceptable. Native bridge between UI and Rust can use Tauri commands/events; separate localhost HTTP API for MCP/browser implies extra hardening and local lifecycle policy.
- **Distribution:** Tauri creates app bundles/installers. Official docs say macOS direct DMG distribution requires code signing and notarization; Apple Developer ID notarization ticket informs Gatekeeper, and signing/notarizing direct distribution is an operational/release burden. A free Apple dev account cannot notarize per Tauri docs. Homebrew cask generally expects signed, Gatekeeper-passing upstream app bundle; CLI MCP config is less straightforward because launching the GUI app as a stdio server is not a natural fit. Could ship separate CLI shim binary with desktop app.
- **Memory:** native shell may be modest, but every UI uses WebKit WebView and its process footprint; exact app RAM footprint is system-dependent and unmeasured. Not automatically lighter than a localhost browser tab, and desktop WebView plus MCP process can duplicate runtime/UI. 8 GB is likely workable for a small app; verify actual physical footprint.
- **Process fit:** app process lifetime naturally supports a persistent UI, but agent stdio still needs a spawned process. Could start Tauri app/daemon and expose HTTP MCP; or provide a Rust stdio helper connecting to daemon. UI ↔ Rust app is well-suited, but MCP client lifecycle and desktop app lifecycle remain distinct. If stdio command launches Tauri app itself, multiple sessions/window management and stdout protocol isolation are pitfalls.

## Packaging patterns in the wild (observations)

- The official GitHub MCP Server offers a **Docker image** as the most common/recommended local setup per its installation guide, plus remote HTTP, native Go binary/build, and host configuration examples. GitHub is now shipping **MCP Apps UI resources** in the same server (React-built HTML assets embedded/registered by its Go server), demonstrating server-delivered tool UI without requiring a separate desktop shell. This UI is rendered in a supporting MCP host, not equivalent to Blueprint’s persistent local web editor.
- Obsidian MCP ecosystem examples use different host-app integration patterns: a community Obsidian plugin runs HTTP MCP inside the long-lived Obsidian desktop process, while an external server can be installed via npm/runtime and stdio or a Docker image. This illustrates that “UI host lives persistently, MCP adapter is separate” is an established pattern, but is not proof of one standard packaging model.
- MCP Apps embeds tool-specific HTML in supported agent host panels; it does not replace a browser-based app UI, and support is host-dependent. Blueprint should not rely on MCP Apps for universal editor access.
- These are representative official/primary repository examples, not a survey of all popular servers. “Popular” is not asserted as an exhaustive ranking.

## Comparison table

| Candidate | MCP SDK status | SQLite path | UI + graph fit | Install/distribution | Memory expectation (not measured) | Process + DB fit |
|---|---|---|---|---|---|---|
| Node + TS, npx | Official Tier 1; v2 packages/current status recently changed | better-sqlite3 native addon; `node:sqlite` built-in but check Node stability | Best shared TS UI/domain; full SPA + Sigma/Cytoscape/D3 | Easiest if Node already installed; npx is not standalone. SEA possible but more involved. | Moderate runtime, potentially multiplied by stdio clients | Separate UI daemon plus stdio shim recommended; WAL concurrent reads, serialized writes |
| Go + embedded SPA | Official Tier 1 | modernc pure-Go/no cgo; mattn CGo alternative | Full React/Svelte and graph ecosystem; embed SPA | Strong standalone release binaries, Homebrew CLI; signing/notarization for polished macOS GUI/cask | Expected low, unverified; browser separate | Shared Go service + persistent daemon and stdio adapter; WAL works for readers, writes serialize |
| Go + templ/htmx | Official Tier 1 | Same as Go above | Lean SSR for editor/forms; graph needs JS island | Same as Go binary | Expected low, unverified | Same Go options; only good if SSR UI state remains manageable |
| Bun/Deno compiled TS | TS SDK Tier 1 explicitly supports both; runtime compatibility still needs tests | Bun built-in bun:sqlite; Deno node:sqlite / WASM alternatives | Shared TS app and graph libs; bundle into executable | Bun/Deno compile single executable; target-specific release QA and Apple signing still needed | Unknown; verify app-specific baseline/8GB Mac | Same service modes possible; binary does not solve stdio lifetime |
| Tauri (Rust+TS) | Rust SDK formal Tier 2; repo reports Tier-1 criteria met | rusqlite/sqlx/native SQLite; pure Rust options need feature check | Strong desktop shell + web graph UI, but two-language domain | Most ceremony: app bundles, Apple Developer ID + notarization for direct macOS distribution | WebView + shell; unmeasured | Persistent desktop app, separate stdio helper or HTTP MCP still needed |

## Shortlist and decision points

1. **Go + embedded SPA** is the strongest packaging/lifecycle baseline if “easy for anyone with an agent” means distribute one binary and avoid a required JS runtime. It has official Tier-1 MCP SDK and a cgo-free SQLite option. Cost: Go/TS domain contract boundary and the need to build a genuinely good SPA.
2. **Node/TypeScript npx** is the strongest same-language implementation and npm ecosystem choice, especially if contributors prefer TS and users commonly already have Node. It does not solve the permanent UI lifecycle by itself; choose daemon+stdio shim and plan a native SQLite dependency strategy.
3. **Bun compiled TS** is the leading experiment if single-binary distribution and one-language UX both matter. Proof-of-concept must establish compatibility with all intended MCP clients/SDK, SQLite behavior, Apple notarization, and idle memory before treating it as production default. Deno is similarly viable but has less clear built-in SQLite fit in the scoped comparison.
4. **Go+templ/htmx** is a narrower alternative, contingent on product UI staying mostly server-driven. Make graph its own JS island.
5. **Tauri** should be shortlisted only if a native desktop app, not localhost browser UI, is a product requirement. It adds platform release effort and does not eliminate stdio subprocess or daemon design.

Important unresolved verification items before a final decision: benchmark small representative builds on the M1 (idle and graph-open, app + browser + agent session), build/test macOS arm64 and clean-machine installs for candidate native SQLite drivers, verify exact current TS SDK semver and Bun/Deno runtime compatibility, and test MCP host support for Streamable HTTP. No measured Blueprint-specific RAM figures are available; all relative memory comments above are qualitative.

## Sources (primary documentation/repositories)

### MCP protocol and SDKs
- MCP SDK tiers/current list: https://modelcontextprotocol.io/docs/2026-07-28/sdk
- SDK tiering requirements: https://modelcontextprotocol.io/community/sdk-tiers
- Current TypeScript SDK repository: https://github.com/modelcontextprotocol/typescript-sdk (README and v2 docs: https://ts.sdk.modelcontextprotocol.io/v2/)
- Go SDK: https://github.com/modelcontextprotocol/go-sdk and https://go.sdk.modelcontextprotocol.io/
- Rust SDK: https://github.com/modelcontextprotocol/rust-sdk and its roadmap https://github.com/modelcontextprotocol/rust-sdk/blob/main/ROADMAP.md
- MCP stdio transport lifecycle: https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/stdio
- MCP Streamable HTTP transport: https://modelcontextprotocol.io/specification/2026-07-28/basic/transports#streamable-http

### SQLite and runtime drivers
- SQLite WAL behavior/limits: https://sqlite.org/wal.html and https://sqlite.org/lang_transaction.html
- modernc pure-Go SQLite: https://pkg.go.dev/modernc.org/sqlite (canonical repo linked from package docs: https://gitlab.com/cznic/sqlite)
- mattn/go-sqlite3: https://github.com/mattn/go-sqlite3
- better-sqlite3 README/API: https://github.com/WiseLibs/better-sqlite3 and https://github.com/WiseLibs/better-sqlite3/blob/master/docs/api.md
- Node built-in SQLite: https://nodejs.org/api/sqlite.html
- Bun compile + SQLite docs: https://bun.com/docs/bundler/executables and https://bun.com/docs/api/sqlite
- Deno compile: https://docs.deno.com/runtime/reference/cli/compile/ and Node sqlite API: https://docs.deno.com/api/node/sqlite/

### UI and Go web tooling
- Go embed: https://pkg.go.dev/embed
- templ: https://templ.guide/
- Sigma.js: https://www.sigmajs.org/docs/ (Sigma uses Graphology; WebGL-oriented)
- Cytoscape.js: https://js.cytoscape.org/
- D3 force simulation: https://d3js.org/d3-force/simulation

### Distribution and examples
- Node SEA: https://nodejs.org/api/single-executable-applications.html
- Bun standalone compile and code-signing notes: https://bun.sh/blog/bun-v1.3
- Deno compile: https://docs.deno.com/runtime/reference/cli/compile/
- Tauri distribution/macOS signing: https://v2.tauri.app/distribute/ and https://v2.tauri.app/distribute/sign/macos/
- Apple notarization / Gatekeeper ticket: https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution
- Homebrew acceptable cask + Gatekeeper policy: https://docs.brew.sh/Acceptable-Casks and formula/cask distinction: https://docs.brew.sh/Adding-Software-to-Homebrew
- GitHub MCP Server install modes: https://github.com/github/github-mcp-server/blob/main/docs/installation-guides/README.md
- GitHub MCP App embedded UI resources: https://github.com/github/github-mcp-server/blob/main/pkg/github/ui_resources.go
- Obsidian plugin example, server inside UI host: https://github.com/aaronsb/obsidian-mcp-plugin
- Docker packaged Obsidian MCP: https://hub.docker.com/mcp/server/obsidian/overview

## Unverified / caveats register

- No primary source establishes comparable runtime RSS on an M1 for these exact app shapes. Qualitative rankings are hypotheses only; benchmark candidate builds rather than deciding on language stereotypes.
- Official SDK tiering list and Rust project roadmap disagree about Rust’s formal Tier 1 position; use the list’s Tier 2 label until updated.
- TypeScript v2 SDK package stability is nuanced across docs/repository/package pages; select exact published versions, inspect npm tags, and validate compatibility.
- No specific SQLite driver was benchmarked with Blueprint’s schema/load. modernc’s “pure Go” description is verified, not a claim of equivalent performance/features to upstream C SQLite.
- Bun/Deno compiled TypeScript plus every selected npm package is not guaranteed by runtime docs; build and exercise an actual stdio MCP binary and UI daemon.
- Homebrew formula/cask acceptance and Apple signing workflow can change; check current policies at release time. Release binaries being unsigned can create Gatekeeper friction even if they are not app bundles.
- “Popular packaged servers” examples are illustrative integration patterns, not a measured popularity analysis.
