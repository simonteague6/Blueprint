---
name: blueprint
description: Use when the learner mentions Blueprint, or wants to capture, plan, or track their learning — a course, a goal, or what they know.
---

# Blueprint

Blueprint is a local-first learning tracker for one learner. It preserves career direction, goals, commitments, resources, and self-reported knowledge on the learner's own machine, and it exposes the same dataset through a command-line interface and an MCP server. Both surfaces read and write that one dataset.

When Blueprint comes up, run `blueprint --skill` for the complete agent manual. The installed command prints the manual, so the rules always match the version the learner shipped. Exact arguments and constraints are in `blueprint --help` and `blueprint <command> --help`.

## Setup

If `blueprint --version` fails, offer to install it: `npm install -g @simonteague6/blueprint`. Confirm with the learner before installing.
