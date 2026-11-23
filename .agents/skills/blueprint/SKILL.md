---
name: blueprint
description: Preserve a learner's career direction, goals, commitments, resources, and self-reported knowledge with Blueprint. Use when the learner asks about their learning plan, progress, saved resources, or wants to record something they are learning.
---

# Blueprint

Blueprint is the learner's local learning tracker. This skill is a thin router with orientation only;
the complete agent manual is generated and printed by the installed CLI (the CLI surface is a later
ticket). Do not treat this file as the manual.

## Start a session

1. Confirm the local backend with the `blueprint_status` MCP tool. If it reports that Blueprint has
   stopped, tell the learner to run `blueprint serve`; do not retry in a loop.
2. Ask what the learner wants to work on before reading records, and read only what that request
   needs.
3. Propose changes in plain language and wait for the learner's agreement before writing.

## Consent and limits

Consent before writes is an agent behavior rule, not a server-side guarantee today. The current MCP
surface is read-only (`blueprint_status`); write tools and their server-side constraints arrive with
the MCP surface. Never claim a change is saved until the tool confirms it, and never infer a
proficiency rating from an unrelated mention.

When the CLI manual is available, read it with `blueprint --skill` and follow it instead of guessing.
