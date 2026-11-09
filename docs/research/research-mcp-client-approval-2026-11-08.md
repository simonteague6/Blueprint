# MCP client approval capabilities for Blueprint

**Research date:** 2026-11-08  
**Question:** What can MCP clients do to obtain explicit user approval for a tool call or batch of changes?  
**Ticket:** [Blueprint #11](https://github.com/simonteague6/blueprint/issues/11) (read only)

## Executive finding

MCP does not provide a universal, server-enforceable “human approved this exact tool call” primitive. Tool annotations are advisory, and host policy/permission UI belongs to the client. Standard elicitation lets a server request user input or consent through a capable client, but acceptance is only meaningful if the server waits for it and commits only the exact approved operation. Blueprint should therefore use a server-side proposal/commit boundary (or explicit approval in Blueprint's own local UI), not rely on clients' generic permission dialogs or model instructions.

## Protocol facts

### Tool metadata and annotations

The current published spec page consulted was version **2025-11-25**; the MCP schema currently identifies that as `LATEST_PROTOCOL_VERSION`. Tool annotations include `readOnlyHint`, `destructiveHint`, `idempotentHint`, and `openWorldHint` (see [Tools spec](https://modelcontextprotocol.io/specification/2025-11-25/server/tools), [schema source](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/schema/2025-11-25/schema.ts)). These describe behavior; they are not a permission contract or authorization token. The spec explicitly says clients MUST treat annotations as untrusted unless from trusted servers. Tool-use UI is not specified, and the spec warns clients SHOULD maintain a human denial path and SHOULD present confirmation prompts for sensitive operations.

Consequences: marking a mutation destructive is useful disclosure but does not require a prompt; marking it read-only inaccurately is unsafe; `readOnlyHint:false` does not prove the user approved. Do not assume clients honor hints consistently. Codex explicitly offers an approval mode `writes` which prompts for tools not marked read-only, meaning it does use this annotation to classify writes, but the docs do not promise semantic validation of the claim.

### Elicitation (form and URL)

[Elicitation spec](https://modelcontextprotocol.io/specification/2025-11-25/client/elicitation): client advertises `elicitation` capability, and server sends `elicitation/create`. Form mode is for structured, in-band user input; supported schema is deliberately restricted to a flat object with primitive fields (string incl email/uri/date/date-time, number/integer with bounds, boolean, enums, and multi-select enum arrays). Nested objects and arbitrary arrays/complex JSON Schema are out. Client must identify requesting server, permit decline/cancel, and let user review/edit before submission. Form mode MUST NOT request secrets/credentials.

URL mode, introduced in 2025-11-25, routes sensitive flows to a URL out of band. Client must show full URL and get explicit consent before opening, and must not prefetch it. The URL-mode `accept` means consent to open/interact, **not** completion and not approval of an application data mutation. Optional completion notification can signal out-of-band completion. URL mode is intended for authentication/payment/sensitive workflows, not an in-client arbitrary proposal review screen.

Neither mode automatically makes the triggering tool call atomic with approval. Server must structure its own state machine. A server may elicit a yes/no/selection as part of a tool call, but cannot infer approval from an LLM-generated argument alone.

### No other general-purpose consent primitive

MCP tool calls are model-controlled by design. `tools/call` request/response has no standardized approval grant, batch approval, or trusted-user identity field. `sampling` lets server ask client/model to generate content, not human approval. `roots`, `instructions`, tool annotations, and standard OAuth authenticate/authorize the client/server connection, not approve a particular state change. An elicitation `accept` is an answer to that elicitation request, not cryptographic proof of human identity or a reusable consent token. (Sources: [Tools](https://modelcontextprotocol.io/specification/2025-11-25/server/tools), [Elicitation](https://modelcontextprotocol.io/specification/2025-11-25/client/elicitation), [schema](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/schema/2025-11-25/schema.ts).)

## Client behavior (official docs reviewed 2026-11-08)

| Client | Approval controls | Elicitation and presentation | Batch/limits |
|---|---|---|---|
| **OpenCode** | Its MCP tools are named `server_tool` (or wrapped in Code Mode). Permission rules can `allow`, `deny`, or `ask`; absent a match defaults to ask in current permission docs. MCP action is normalized tool name; rule is tool-level, not an approval UI over proposed profile changes. `allow` permits without prompt. See [permissions](https://opencode.ai/docs/permissions/) and [MCP](https://opencode.ai/docs/mcp-servers/). | Current MCP docs explicitly say server elicitation appears as a form or URL link and dismissing cancels. Thus client-mediated input/consent is supported in current documented OpenCode. Generic permission ask concerns calling the tool; elicitation is a separate server-driven request. | No documented multi-row partial approval widget for arbitrary tool call batch. Inference: represent per-item decisions as form enum/checklist only if the client supports it; built-in form has restricted schema and may not offer rich review. |
| **Claude Code** | Permission system has allow/ask/deny rules; MCP tools can be matched by `mcp__server__tool`, and `mcp__*` deny. Manual mode prompts for first use of tools, options can allow once or save rules depending prompt; `dontAsk` denies prompting actions, while bypass mode skips prompts. MCP tool prompt support is documented. See [permissions](https://code.claude.com/docs/en/permissions.md), [MCP](https://code.claude.com/docs/en/mcp.md). | Claude Code documentation has a “Respond to MCP elicitation requests” section and states interactive clients display elicitation UI; the docs also describe that pending elicitation holds the tool call. Exact form UI varies by version. Non-interactive `claude -p`/SDK behavior is not equivalent to interactive approval; elicitation hooks/SDK callback may be involved, and MCP tasks requiring input are canceled in non-interactive mode. | Generic tool permission approves/rejects a call, not selected fields/changes within its arguments. No documented partial batch approval UI for MCP mutation payloads. MCP permission allow rules may suppress future prompts. |
| **Claude Desktop** | It supports MCP server connections, but official public documentation reviewed does not establish a stable per-MCP-tool mutation approval/allow-deny rule system comparable to Claude Code's. Do not transfer Claude Code CLI permissions to Desktop as fact. | Claude Desktop supports MCP server interactions; client-specific elicitation behavior was not clearly documented in sources available here. **Unverified** whether current Desktop implements form and URL elicitation in all surfaces/versions; test exact release before depending on it. | No verified partial batch approval guarantee. |
| **Codex CLI** | Official Codex MCP docs expose `default_tools_approval_mode`: `auto`, `prompt`, `writes`, `approve`, plus per-tool override. `writes` prompts tools not marked read-only; `prompt` / `approve` wording is configured at host, and tools can be allow/deny-listed with enabled/disabled tools. See [Codex MCP docs](https://developers.openai.com/codex/mcp). CLI and Codex desktop/IDE share configuration. | The current official MCP page reviewed lists supported transports, instructions and tool approval configuration, but does not document elicitation capability/UI. **Unverified** if CLI currently negotiates form or URL elicitation; do not depend on it without probing capability in the exact shipped build. Tool outputs are returned to model; docs do not promise user-visible review UI of every result. | Approval modes are per tool, not per item in a batch; no partial batch confirmation documented. `writes` classification depends on annotation, which is server-authored metadata. |

**Important note on “actual behavior”:** docs describe client policy, not a guarantee that every prompt is visible in all unattended modes. Non-interactive/headless modes, saved approvals, broad allowlists, and bypass modes can remove the human from the loop. Permission is granted to invoke a tool, not necessarily to approve the tool's semantics or each change. For high assurance, use interactive configurations and verify on target releases.

## What Blueprint's server can enforce

**Can enforce itself:**

- Separate proposal from mutation: `propose_*` validates and stores a pending immutable snapshot; `apply_proposal(id, approval)` commits only that snapshot, with expiry, one-time use, ownership/session binding, optimistic version check, and audit record.
- Make read/list/propose tools side-effect-free; deny direct mutation tools or make them only create pending proposals. This blocks accidental writes even when host permissions auto-allow calls.
- Require a confirmation datum that is not inferable from the model's proposed content alone. If the server has only the same MCP channel and accepts an LLM-supplied `confirm: true`, this is **not** reliable human approval: model can self-approve, including after malicious prompt injection.
- Use local Blueprint UI to display exact before/after diff and accept/reject; bind approval to a short-lived opaque proposal ID and exact payload/version. The MCP commit call can then carry the UI-issued capability. For true assurance, the capability must be unavailable to the model until user acts (e.g., delivered over separate UI/authenticated channel); merely publishing a “confirm” tool does not create that boundary.

**Cannot enforce via standard MCP alone:**

- Force a conforming-but-unhelpful client to show the user every tool call or honor `destructiveHint`.
- Know that a human, rather than model/automation, supplied ordinary tool arguments or clicked “accept” without an authenticated user channel.
- Stop a client whose tool has been auto-approved, allowed always, or called in bypass/headless mode from invoking the tool. MCP transport's caller is the client process.
- Prove user reviewed a batch's whole diff unless a trusted UI does the rendering and approval binding.

### Local app / token design and pitfalls (inference/recommendations)

For a local-first Blueprint, keep mutation authority in the local data service and use an out-of-band local UI approval when practical. Proposal records should include exact normalized operations, diff, base revision, user/profile ID, expiry, and nonce. The UI should approve the exact contents, then issue one-time capability bound to proposal ID/hash and revision; commit endpoint validates it and rejects stale, altered, replayed, or expired approval. Prefer localhost-only authenticated IPC/loopback with origin protection; a bearer token placed in MCP tool results or model-visible resources is not out-of-band—the agent can reuse it or leakage can be prompt-injected. Don't rely on a static “approval secret” in environment/config visible to the MCP server/model.

A two-tool `create_proposal` → `confirm_proposal` pattern is useful UX but not a human gate by itself if the model can call both. Likewise a prompt saying “ask the user first,” a tool argument named `approved`, or elicitation form with a yes/no field is not an unforgeable gate: server cannot tell if the human actually answered. Elicitation can improve human interaction only if client's UI is trusted and server receives its response directly; standard MCP does not cryptographically attest the respondent. This distinction is especially important in clients with saved tool allowances and in agents reading untrusted resources/web pages. Prompt injection can urge the model to call confirmation or mark approval; secure design denies that path at the server rather than relying on model alignment.

## Design implications for Blueprint

1. Treat host permission prompts as a useful defense-in-depth layer, never as the data-integrity guarantee.
2. Default mutation operations to *propose-only*. Make proposal creation non-mutating and commit depend on approval the agent cannot fabricate.
3. For trustworthy approval, use a Blueprint-owned UI with a human-readable, exact before/after diff and explicit accept/reject, then issue a short-lived one-time grant bound to proposal hash and current profile revision.
4. Use MCP elicitation for missing structured user preferences or input, not as the sole consent authority for saving goals/plan/profile. Its restricted flat schema is unsuitable for rich nested diffs.
5. Provide per-item approval in Blueprint UI when needed; generic client prompts authorize the whole tool call and no reviewed client documents partial approval of a batch.
6. Use annotations honestly (`readOnlyHint` only for tools that cannot mutate; destructive hint for real destructive operations) and test all four clients. They signal intent, do not enforce it.
7. Handle direct mutation calls defensively even when offered: reject absent valid grant; do not change state on approval cancellation, timeout, decline, stale version, or malformed request.

## Sources

- MCP [Tools specification, 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)
- MCP [Elicitation specification, 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/client/elicitation)
- MCP [versioned protocol schema](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/schema/2025-11-25/schema.ts)
- OpenCode [Permissions](https://opencode.ai/docs/permissions/) and [MCP servers](https://opencode.ai/docs/mcp-servers/)
- Anthropic [Claude Code MCP](https://code.claude.com/docs/en/mcp.md), [Permissions](https://code.claude.com/docs/en/permissions.md), and [Security / prompt injection](https://code.claude.com/docs/en/security.md#protect-against-prompt-injection)
- OpenAI [Codex MCP](https://developers.openai.com/codex/mcp)
- Blueprint [Issue #11](https://github.com/simonteague6/blueprint/issues/11)

## Gaps / verification caveats

No client was instrumented interactively in this research. Client details reflect first-party documentation accessible on 2026-11-08. Claude Desktop elicitation support and Codex CLI elicitation negotiation/UI remain explicitly unverified. Verify exact app versions, modes (interactive vs headless), per-tool prompt UI, and whether tool annotations affect prompts before treating any behavior as a product requirement. OpenCode's permission docs and MCP docs reflect V2 documentation; older V1 behavior can differ.
