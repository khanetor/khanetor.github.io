---
name: two-reviewers
description: Use when the user asks to review code or a PR with two reviewer subagents, both reviewers, or llm-reviewer and decision-reviewer together.
---

# Review with two reviewer subagents

Call `subagent` once with `tasks` for `llm-reviewer` and `decision-reviewer` (`agentScope: "user"`), using the same task text and `cwd` for both.

- Target: what the user named, else the uncommitted changes, else the current branch against its base.
- The task contains only the target and the requirements, quoted verbatim from the user's requests or the ticket. Fetch the ticket if you can; if you can't, say so instead of inventing requirements. Never pass your plan, your summary, or why the code is written this way.
- Show both reports unchanged. Then add one short merged list by urgency: shared findings first, the reviewer named for each item, duplicates merged by root cause without losing distinct cases, and disagreements and unresolved blockers kept. A reviewer that doesn't mention an issue isn't disagreeing. Say if a review didn't run.
- Fix nothing until the user says which findings to fix.
