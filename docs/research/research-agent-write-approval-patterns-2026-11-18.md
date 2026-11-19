# How comparable products approve agent-proposed changes

**Research date:** 2026-11-18

**Ticket:** [How comparable apps approve agent-proposed changes](https://github.com/simonteague6/Blueprint/issues/18)

**Informs:** [Approval model for agent writes](https://github.com/simonteague6/Blueprint/issues/12), under [Blueprint MVP map](https://github.com/simonteague6/Blueprint/issues/1)

**Status:** Research and options, not a Blueprint policy decision.

## Finding

The six comparisons expose three different boundaries: **permission to call a tool**, **a saved proposal separate from accepted data**, and **an execution gate controlled outside the proposing agent**. These are not interchangeable. ChatGPT and Claude document configurable client prompts; Todoist delegates change confirmations to the assistant; Notion has persistent suggestions but also lets the assistant accept them; n8n gates selected tool executions; GitHub separates an agent's working branch from integration into the target branch.[^openai][^claude][^todoist][^notion-suggestions][^n8n][^github-security]

**Transferable inference:** A good review screen does not itself prevent self-approval. Exact proposed content, reviewer authority, current-data checks, and recovery are separate design questions. This research does **not** answer whether Blueprint must require its own app-UI confirmation.

### Evidence and scope

- **D — documented:** First-party descriptions, not independently observed runtime behavior.
- **S — source-inspected:** Narrow implementation paths at pinned commits; neither a security audit nor proof that the hosted service runs that revision.
- **I — inference:** Analysis or possible Blueprint designs, not product guarantees.
- **Undocumented** means *not established by the sources reviewed*, not necessarily absent.

The sample prioritizes external-agent changes to saved tasks, documents, and records. n8n supplies a workflow-gating contrast; GitHub is the sole coding-product contrast. ChatGPT/Claude are hosts and Todoist/Notion are connected services, so these are six surfaces, not six independent end-to-end stacks. No accounts were exercised or mutation flows tested. The earlier [MCP client approval research](research-mcp-client-approval-2026-11-08.md), resolved through [MCP client approval capabilities](https://github.com/simonteague6/Blueprint/issues/11), supplies the protocol caveat; its recommendations are not treated as approved policy.

## Short comparison

| Surface | Permission scope and review location (D) | What separates proposal from execution? | Friction / limitation (I unless stated) |
| --- | --- | --- | --- |
| **ChatGPT connected apps** | Account/workspace defaults and app/connection overrides; action approval card in ChatGPT; one-off or remembered allowances. | Client policy; exact immutable mutation binding and server-verifiable human approval are undocumented. | Convenient capture after allowance; prompts can disappear for later actions. [^openai] |
| **Claude connectors** | Tool/category controls plus Manual/Auto/Skip mode; chat/Cowork prompt; rolling-out **Always ask** tool setting. | Host policy; **Needs approval** can be automatically approved in Auto/Skip. | Granular controls, but behavior depends on mode, surface, organization, and saved choices. [^claude][^cowork] |
| **Todoist MCP** | OAuth `data:read_write`; per-change prompts configured in the assistant. | Authorized tools write tasks directly; no target-app proposal gate established. | Fast task capture; preview and bulk success are not equivalent to human approval or atomicity. [^todoist][^todoist-source] |
| **Notion MCP** | Direct writes coexist with suggested edits; suggestions reviewed on the page or resolved through MCP. | Saved suggestion with before/after diff and stale-text rejection; agent-accessible resolution is not human-only separation. | Per-suggestion review; Business/Enterprise requirement; overlap and stale-text constraints. [^notion-suggestions][^notion-pages] |
| **n8n HITL tools** | Builder gates all or selected tools; review via n8n Chat, Slack, email, or another configured channel. | Workflow pauses; approval dispatches stored tool inputs (S). | Stronger execution boundary, but channel security, message completeness, and ungated alternatives need configuration. [^n8n][^n8n-source] |
| **GitHub Copilot cloud agent / PRs** | Agent works on one branch; review/merge rules govern integration; PR UI and comments. | Working changes persist separately; cloud agent cannot approve/merge its PR; stale-review protections are configurable. | Rich batch diff/history, but whole-PR integration and reviewer overhead; other Copilot features can supply automated approvals. [^github-security][^github-branches][^github-ai-review] |

## Concrete flows and lifecycle

### 1. ChatGPT: action card and remembered connection permission

**D — flow:** Connect an app account, then ask for a supported change. Depending on effective permissions, ChatGPT shows a card describing the app and proposed action. The user can deny, allow once, allow future low-risk actions, or, where eligible, always allow. Available policies include **Always ask**, **Allow read actions**, **Allow low-risk actions**, and connection/app-specific **Allow all actions**. The last is not offered by the standard account/workspace-wide selectors. A connection-specific setting affects that connection, not every account using the app.[^openai]

**D — boundary:** App permissions control prompts, not provider access or workspace policy. Financial-provider transaction confirmation remains separate even after a saved ChatGPT allowance. Changing prompt policy does not revoke access; disconnecting does.[^openai]

**Gap:** The reviewed page does not establish an immutable full diff, per-item batch acceptance, editable approval payload, persistent pending-proposal inbox, revision/expiry checks, replay protection, or undo/history guarantees. Denying the current action is documented; cancellation of a multi-step operation or rollback of earlier writes is not. **I:** This pattern optimizes interaction cost, not a target service's proof that a human approved exact content.

### 2. Claude: tool policy is not the same as mandatory human review

**D — flow:** Connect a service; on Team/Enterprise, an owner can restrict tool categories or individual tools to **Always allow**, **Needs approval**, or **Blocked**, within source-system permissions. In Manual mode, a Needs approval call pauses for Allow/Deny. In Auto it can run without asking unless the automated risk check intervenes; in Skip it is approved. The newer **Always ask** setting is documented to pause in chat/Cowork in every mode, but is rolling out, is not fully supported in Dispatch/research, and can be overridden by a later Always allow choice. Scheduled tasks can wait, finish without the tool, or receive an allowance for all scheduled runs.[^claude][^cowork]

**D — concrete writes/recovery:** The Microsoft 365 connector can create drafts, send mail, edit calendars, and modify files. Its confirmation behavior depends on mode and organization/account settings, with install-date-dependent changes beginning November 9, 2026. Do not infer “every send always needs a person.” Its guide documents Microsoft 365 audit events; sent emails carry agent attribution, but file/calendar/Teams writes currently do not. File deletion moves items to the recycle bin.[^m365]

**Gap:** These sources do not establish exact immutable approval binding, partial batch review/correction, a saved mutation-proposal queue, data-version checks, or general replay/rollback guarantees. A cloud task/session continuing across devices is not evidence of a durable approval transaction. **I:** Permission labels need a mode matrix; an “approval” label alone is misleading.

### 3. Todoist: OAuth authorizes direct task management

**D — flow:** The official hosted MCP requests `data:read_write`. After authorization, an assistant can create/edit/complete tasks and reorganize projects. Todoist's “asked to approve every change” guidance explicitly points to the assistant's permission settings. Revoking the connection removes access immediately; it is not an undo operation. Activity history is plan-dependent, and the help page describes correcting accidentally lost recurrence manually.[^todoist]

**S — useful batch counterexample:** In the official repository's `manage-assignments` implementation, `dryRun` defaults to false. A dry run validates and returns expected assignments; executing is another call without dry-run mode, not consumption of a stored human-approved proposal. Each task is updated independently, failures are reported per task, and successful updates are not undone when another fails. The tool itself calls `client.updateTask`; the inspected path has no separate human-approval input. This observation is scoped to this tool/revision, not every Todoist tool or the hosted deployment.[^todoist-source]

**Gap:** Durable proposals, exact-content grants, stale-preview rejection, human-only application, and general replay/undo guarantees are not established. **I:** Showing a preview and later resubmitting a write is weaker than binding approval to that preview. Partial *execution* is not partial *acceptance*.

### 4. Notion: persistent, stale-aware suggestions with agent-accessible acceptance

**D — flow:** Fetch accepted page text; call `notion-create-suggested-edit` with exact, uniquely matching `old_text` and proposed `new_text`. The result identifies a pending suggestion. It appears on the page with a discussion; fetched page text remains accepted content only. `notion-get-suggested-edit` returns the before/after diff and allowed actions. A person can review in Notion—but `notion-resolve-suggested-edit` also lets the assistant accept or reject by suggestion URL. Comment access permits proposing; acceptance requires edit access and relevant capabilities. The feature requires Business/Enterprise.[^notion-suggestions]

**D — corrections/staleness:** Each suggestion is one change, potentially spanning blocks. Separate suggestions provide individual resolution, not documented field-level acceptance within one suggestion. Pending suggestions cannot overlap. To correct one, reject and recreate it. Editing covered text makes the suggestion stale: it cannot be read or accepted, only rejected. This binds acceptance to a stored proposed change with a documented stale-content check, but does not establish a general multi-record transaction, expiry, or exactly-once replay contract.[^notion-suggestions]

**D — bypass/recovery:** Direct page mutation tools coexist with suggestions. The security guide recommends enabling client confirmations; the resolution tool's destructive annotation asks *clients that honor annotations* to prompt. Therefore this is not a mandatory human-only proposal path. Version-change tools report who changed content; history/restore is plan-limited. Restoring a past version can undo other people's later edits and remove later comments. Its two-call `user_confirmed: true` convention is agent-supplied, not documented human attestation. Trash restoration can require restoring the parent first.[^notion-pages][^notion-security][^notion-suggestions]

**I:** This is the closest non-coding model for a persistent proposal inbox and explicit stale rejection, while also illustrating how easy it is to expose self-approval.

### 5. n8n: gate an execution, not just an agent's intention

**D — flow:** A workflow builder attaches a human-review step to selected tools. The agent requests a tool; execution pauses and sends a request through the configured channel. Approve runs the AI-specified input; deny cancels that call and informs the agent. The reviewer message can render `$tool.name` and `JSON.stringify($tool.parameters)`, including `$fromAI()` arguments. Completeness depends on the builder's message. Gmail's simple approval surface offers approve-only or approve/disapprove buttons.[^n8n][^n8n-gmail]

**S — argument binding and link handling:** The inspected approval processor dispatches `hitl.originalInput` after an affirmative response rather than asking the model to regenerate arguments. The waiting-webhook implementation validates signed send-and-wait URLs, including action parameters such as `approved=true`, and handles already-running/finished executions. It also contains an explicit legacy-execution compatibility path without token validation. These are useful controls, not proof of authenticated reviewer identity, secret-link isolation from the agent, race-free exactly-once execution, or protection against stale downstream records.[^n8n-source][^n8n-webhooks]

**D/S — lifecycle limits:** Generic Wait-node documentation describes database-backed pause/resume; the send-and-wait helper supports indefinite waits or configured deadlines. This does not establish identical restart/timeout behavior for every HITL channel/version, or that timeout equals approval. The reviewed HITL contract is binary per call, not an editable partial-batch review or dependency-aware transaction. No universal downstream undo is promised; Gmail permanent deletion is explicitly irreversible.[^n8n-wait][^n8n-wait-source][^n8n][^n8n-gmail]

**I:** A separate reviewer channel can be a meaningful authority boundary only if the agent cannot access its approval capability or invoke an equivalent ungated write.

### 6. GitHub: persistent working changes, separate integration authority

**D — flow:** In the documented cloud-agent PR flow, the agent can push only to its assigned branch (normally a new `copilot/` branch). It creates persistent branch/PR changes but cannot mark its draft ready, approve, or merge it. A reviewer examines the diff; corrections can be requested with `@copilot` comments or pushed directly. The initiating user's approval does not count toward required approvals. Commits are attributed/signed and link to session logs.[^github-security][^github-review]

**D — exactness/recovery:** Branch protection can dismiss approvals when the recorded diff changes or require approval of the latest reviewable push by someone else. These are optional rules, not universal defaults; admin/bypass rules matter. A PR packages multiple changes, but merging is not documented as accepting arbitrary selected hunks: remove unwanted changes or split the proposal, then review the resulting diff. Reverting a merged PR creates another PR and can encounter conflicts; it is not an unconditional rollback of all effects.[^github-branches][^github-revert]

**D — current-product qualification:** Do not generalize “Copilot cannot approve” to every Copilot feature. Opt-in Copilot **code review** can submit approvals counting toward required reviews, with dismissal on new commits. **Agent Merge** fixes selected blockers and can be combined with auto-merge; enabling it does not itself enable auto-merge or remove review requirements. It does not support stacked PRs. The cited cloud-agent restriction and these separate features must be evaluated together for an actual repository. The sources reviewed do not settle every combination, including AI review of AI-authored changes.[^github-ai-review][^github-agent-merge]

**I:** The transferable idea is a durable staging area plus restricted integration authority, not importing Git branches or multi-person review wholesale into a personal app.

## Evidence gaps and distinctions to preserve

1. **Human authority versus model-supplied confirmation.** No reviewed generic MCP prompt establishes target-server-verifiable human approval. Notion explicitly exposes proposal resolution; n8n needs channel/access analysis; GitHub's boundary is scoped to particular actors and repository rules. Neither an `approved` boolean nor an annotation proves who acted.
2. **Exact input versus current-world validity.** n8n preserves tool arguments, but external records may change while waiting. Notion documents stale covered-text rejection. GitHub documents configurable diff invalidation. Do not infer equivalent revision checks in ChatGPT, Claude, or Todoist.
3. **Pending persistence versus history.** Notion suggestions and GitHub PRs persist as reviewable objects. Saved permissions, chat transcripts, Todoist activity, and Microsoft audit logs serve different purposes. Their existence does not demonstrate a resumable pending proposal, full before/after history, or reversibility.
4. **Batch acceptance versus batch outcome.** Notion resolves separate suggestions; n8n approves a tool call; Todoist's inspected bulk operation can partially succeed; GitHub integrates the resulting PR diff. None of these establishes a universal dependency-aware, partially accepted, all-or-nothing batch protocol.
5. **Denial versus cancellation versus undo.** Denying an unexecuted call does not reverse preceding calls. Revoking access does not undo changes. Rejecting a suggestion is different from restoring a page, and restoring a page can overwrite unrelated work. General expiry, duplicate submission, crash-between-approval-and-write, and retry semantics remain unverified unless specifically described above.

These are evidence limits, not claims that the products lack further protections. Follow-up validation should exercise changed data while waiting, corrected proposals, duplicate clicks/calls, restart after approval, mixed-success batches, and agent access to approval links on the exact chosen deployment.

## Three Blueprint options to return to grilling

**I — alternatives, not recommendations or accepted requirements.** Blueprint has an external agent and a browser UI sharing one backend, not an in-app agent loop. Its [current vocabulary](../../GLOSSARY.md) distinguishes saving a Resource from choosing a Commitment, and makes Proficiency self-reported. That suggests useful policy questions, not automatic exemptions.

| Option | Possible flow | Benefit | Cost / unresolved risk |
| --- | --- | --- | --- |
| **A. Client-governed direct writes** | Expose bounded write tools; rely on client permission settings, with transparent results/history. | Least interruption; natural conversational quick capture; resembles Todoist. | Explicitly accepts the absence of backend-verifiable per-change human approval. Saved allowances, mode changes, and injection can bypass intended review. Recovery must be designed separately. |
| **B. Risk-tiered capture plus gated changes** | Permit a narrowly defined direct capture operation, perhaps saving only a Resource's URL/title. Store proposed changes to accepted goals, Commitments, Placement, or Proficiency separately for trusted review. | Keeps capture quick while protecting changes to the learner's stated direction/knowledge. | Requires an exact boundary: linking, deduplication, replacement, inferred ratings, and “capture” that implies commitment can cross it. Reviewer authority and bypass prevention still need design. |
| **C. Uniform proposal-and-apply boundary** | All agent-originated domain writes create persistent proposals. A trusted review surface applies an exact reviewed revision; agent cannot grant itself approval. | One comprehensible rule; supports deferred/batch review and an auditable accepted-data boundary. | Most friction, including trivial capture; proposal persistence, corrections, dependencies, stale rejection, duplicate apply, and recovery add scope. The trusted surface could be app UI or another explicitly trusted channel; this research does not choose it. |

For B/C, a possible engineering checklist is: store normalized operations and base revisions; show exact before/after and side effects; bind decisions to the reviewed revision; invalidate approval after correction; exclude approval authority from agent tools; define terminal states and duplicate/retry behavior. These are design candidates requiring agreement, not observed universal product features. Undo/history should be scoped independently of approval.

## Questions returned to live grilling

1. Is “save this Resource URL/title” immediately accepted user data, or a pending suggestion? Which exact fields/side effects, if any, may bypass review?
2. For goals, Commitments, Placement, and self-reported Proficiency, is conversational assent sufficient, or must the backend distinguish a person from an automated client?
3. If that distinction is required, will the learner accept switching to Blueprint's UI, or is another trusted review channel needed? What access must the external agent explicitly *not* have?
4. Is the approval unit a field, entity, independent change, or dependent group? If a proposed Commitment is rejected, what happens to its proposed Placement and goal links?
5. Can the learner edit a proposal before accepting? Does that create a new revision requiring a fresh review, and should stale changes be rejected or explicitly rebased?
6. Must pending proposals survive restarts? What are expiry/cancellation rules, and what should happen after a duplicate apply or a crash with an uncertain outcome?
7. What must history retain: accepted changes only, rejected proposals too, original agent text, corrected content, actor, or before/after values? Which changes need undo without overwriting later learner edits?

## Primary sources

All documentation below was reviewed for this 2026-11-18 research snapshot; rolling documentation and availability may change. Source inspection is pinned separately.

[^openai]: **D — OpenAI**, [Managing app permissions in ChatGPT](https://help.openai.com/en/articles/20001495-managing-app-permissions-in-chatgpt): permission options, action cards, connection scope, financial confirmation, disconnection.
[^claude]: **D — Anthropic**, [Use connectors to extend Claude's capabilities](https://support.claude.com/en/articles/11176164-use-connectors-to-extend-claude-s-capabilities): source access, organizational tool/category restrictions.
[^cowork]: **D — Anthropic**, [Get started with Claude Cowork](https://support.claude.com/en/articles/13345190-get-started-with-claude-cowork), “Choose how Claude checks with you” and “Have Claude always ask”: mode matrix, rollout/surface exceptions, scheduled runs.
[^m365]: **D — Anthropic**, [Microsoft 365 connector security guide](https://support.claude.com/en/articles/12684923-microsoft-365-connector-security-guide): write tools, account/install-date qualifications, attribution, audit logs, recycle-bin behavior.
[^todoist]: **D — Todoist**, [Connect Todoist to an AI assistant](https://www.todoist.com/help/todoist/todoist-and-ai/connect-todoist-to-an-ai-assistant-xMSzFfHng): official endpoint, OAuth scope, client-managed prompts, revocation, recurrence/history.
[^todoist-source]: **S — Todoist (Doist)**, [`manage-assignments.ts`, commit `c960328d964f8e2fe71ae1971cdf295e2607711a`](https://github.com/todoist/todoist-mcp/blob/c960328d964f8e2fe71ae1971cdf295e2607711a/src/tools/manage-assignments.ts), especially lines 39–43, 83–104, 166–239, 269–361, 433–440: optional dry run, independent updates, per-task failures, fresh execution call. Hosted-version equivalence unverified.
[^notion-suggestions]: **D — Notion**, [Work together in Notion — technical reference](https://developers.notion.com/guides/mcp/tools-comments-reference), “Suggest edits” and version/restore sections: pending objects, diff, resolution tools, capabilities, stale/overlap rules, recovery.
[^notion-pages]: **D — Notion**, [Create and organize pages](https://developers.notion.com/guides/mcp/tools-pages): direct mutation tools coexist with suggestions.
[^notion-security]: **D — Notion**, [MCP security best practices](https://developers.notion.com/guides/mcp/mcp-security-best-practices): client confirmations are recommended; tool content is untrusted.
[^n8n]: **D — n8n**, [Human-in-the-loop for tools](https://docs.n8n.io/build/integrate-ai/ai-examples/human-in-the-loop-for-tools/): selective tool gating, channels, approve/deny semantics, parameter rendering.
[^n8n-gmail]: **D — n8n**, [Gmail message operations](https://docs.n8n.io/integrations/builtin/app-nodes/n8n-nodes-base.gmail/message-operations/): approval buttons, simple versus complex approvals, irreversible delete.
[^n8n-source]: **S — n8n**, [`processHitlResponses.ts`, commit `a80147a3e46569a695a33ca628ca03a56a13c290`](https://github.com/n8n-io/n8n/blob/a80147a3e46569a695a33ca628ca03a56a13c290/packages/%40n8n/nodes-langchain/utils/agent-execution/processHitlResponses.ts#L138-L160): approved response dispatches stored `originalInput`. Hosted-version equivalence unverified.
[^n8n-webhooks]: **S — n8n**, [`waiting-webhooks.ts`, same pinned commit](https://github.com/n8n-io/n8n/blob/a80147a3e46569a695a33ca628ca03a56a13c290/packages/cli/src/webhooks/waiting-webhooks.ts#L291-L440): token/HMAC validation, legacy path, execution-state checks; later engine-v2 path also delegates step/token validation.
[^n8n-wait]: **D — n8n**, [Wait node](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.wait/): execution data offloaded to database and reloaded on resume; not a verification of every HITL channel.
[^n8n-wait-source]: **S — n8n**, [`configureWaitTillDate.util.ts`, same pinned commit](https://github.com/n8n-io/n8n/blob/a80147a3e46569a695a33ca628ca03a56a13c290/packages/nodes-base/utils/sendAndWait/configureWaitTillDate.util.ts): indefinite default and configurable interval/date deadline.
[^github-security]: **D — GitHub**, [Risks and mitigations for GitHub Copilot cloud agent](https://docs.github.com/en/copilot/concepts/security-governance-and-network-settings/risks-and-mitigations): scoped branch/credentials, PR-author/reviewer restrictions, traceability.
[^github-review]: **D — GitHub**, [Review output from Copilot](https://docs.github.com/en/copilot/how-tos/copilot-on-github/use-copilot-agents/review-copilot-output): reviewer feedback, direct corrections, workflow approval and configurable automation.
[^github-branches]: **D — GitHub**, [About protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches): recorded-diff stale dismissal, latest-push review, bypass and integration rules.
[^github-revert]: **D — GitHub**, [Reverting a pull request](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/incorporating-changes-from-a-pull-request/reverting-a-pull-request): new revert PR and conflict limitations.
[^github-ai-review]: **D — GitHub changelog**, [Copilot code review can now approve pull requests](https://github.blog/changelog/2026-09-01-copilot-code-review-can-now-approve-pull-requests), 2026-09-01: opt-in approvals, required-review counting, new-commit dismissal; announced as public preview.
[^github-agent-merge]: **D — GitHub**, [Getting pull requests ready to merge with Agent Merge](https://docs.github.com/en/enterprise-cloud@latest/copilot/how-tos/copilot-on-github/use-copilot-agents/watch-and-fix-pull-requests): selected blocker fixes, review requirements, separate auto-merge.
