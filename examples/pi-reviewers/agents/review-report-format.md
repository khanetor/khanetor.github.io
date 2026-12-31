# Review report format

Shared by `llm-reviewer` and `decision-reviewer`. It has no frontmatter, so the subagent extension never loads it as an agent.

Write very simple English: short sentences, everyday words. Explain a technical term the first time you use it.

1. Start with `What this change does:` in two or three sentences.
2. Group findings that have a severity under **Must fix**, **Should fix** and **Nice to have**, in that order; skip empty groups. The reviewer's own file sets severity and any extra sections.
3. Number findings across groups, so the user can say "fix 2 and 5". Each has a short title with `path:line` and four parts of one or two sentences:
   - **What this is:** what the code does.
   - **Problem:** this input or situation leads to this wrong result.
   - **Fix:** the smallest change that works; prefer deleting code.
   - **If we skip it:** what happens.
4. End with:
   - `Verdict: Ship.` or `Verdict: fix 1 and 3 first.`
   - `Lean: -<N> lines possible.` if findings remove code, comments or tests.
   - `Not checked:` in one line, if something mattered and you couldn't check it.

If there are no findings and no pending check could change the verdict: `What this change does:`, then `Looks good. Ship.` and one line on what you checked.
