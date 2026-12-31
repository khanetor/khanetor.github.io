---
author: Kha Nguyen
pubDatetime: 2026-12-08T00:00:00.000+07:00
title: "What my two Pi reviewers miss"
slug: pi-reviewers-what-they-miss
featured: false
draft: false
ogImage: ../../assets/images/pi-reviewers-what-they-miss-og.png
tags:
  - ai
  - pi
  - code-review
  - decision-models
description: "What fifteen side-by-side reviews taught me about where two reviewers help each other, which rules got in the way, and what I changed."
---

My `decision-reviewer` told me to remove two duplicate tests. It's an AI code reviewer: a large language model (LLM) reads the change, and a decision model, `d3`, answers fixed questions about its findings. I described the setup in [the previous post about my two Pi reviewers](/posts/pi-review-subagents/).

On that same review, it also found a regression that could show a banner to visitors who shouldn't see it. The duplicate tests went under **Should fix**. The regression went under **Uncertain**. In the report's closing verdict, the tests came first — and that's the line my eye goes to first, every time.

The reviewer found and explained the bug. It just didn't put it where I'd look first.

I usually run it next to a second reviewer, `llm-reviewer`, where one LLM does the whole review without a decision model. I went back through the first seven runs that used both, rewrote the rules that didn't work, and tested the result on a small function with a known bug. Then I looked at how it held up in eight more reviews, which makes fifteen in all.

![Pi sends one review request to two reviewers. The decision-reviewer's report lists the duplicate tests under Should fix but the banner regression only under Uncertain, so the report's closing verdict names the tests first](@/assets/images/pi-reviewers-what-they-miss.svg)

## Each reviewer caught something the other one missed

In each of those first seven runs, I'd asked both reviewers to look at the same change. I checked the reports against the drafts or code they actually reviewed, not the versions after the fixes. I didn't count agreement as proof that a finding was right, or a merged pull request as proof that the reviewer had found everything.

On [the Relay post](/posts/pi-virtual-model-relay/), the LLM-only reviewer caught an inaccurate description of timeouts. I'd written it as if a timeout meant the planner would have to make the first edit. The router can ask again later in the same turn. The other reviewer caught a different mistake: I used the same name for the coding model in two versions of Relay, but the versions pointed to different models. That finding came from its LLM reading the code, not from a rule that knew anything about model names.

On the banner change, one reviewer traced a mismatch between the redirect and the caching decision. The other followed a request without a visitor ID and found that the banner could still appear. Both were worth bringing up, and neither report alone had both. They also independently flagged one of the duplicate tests. I only needed to read that finding once.

The runs show me what I got by using the two together. They don't tell me how much of the difference came from the decision model: the two setups use different language models, and in one run I gave one reviewer a more specific task.

## I was asking d3, my decision model, a question it couldn't answer

The decision model is `d3:4b`, which I run on my laptop. It doesn't write text the way an LLM does. It gets a question with a fixed set of answers and gives each answer a score. All of its questions live in one YAML file, `decision-reviewer.rules.yaml`. This was the rule for severity, shortened:

```yaml
finding.severity:
  type: choice
  instructions: Which severity does this review finding deserve?
  criteria:
    must: A bug, security hole, data loss, a missed requirement, or a comment or test that hides a bug
    should: Risky code without a test, real slowness, duplication, or a comment or test cleanup
    nice: A small speed-up, or a shorter form of code that already works
```

That's a lot to pack into one decision. `d3` has to weigh everything at once and settle on one label, and the label only counts if its score reaches 0.8, the same cutoff as in the first post. In 27 of 30 severity checks across those seven runs, counting retries, no label got there and the answer came back **Uncertain**. The only label that ever made it was **Should fix**.

That's what happened to the banner regression. `d3` leaned toward `must` with a score of 0.71, then 0.78 when the reviewer retried with more evidence. Close, but still **Uncertain**. The two duplicate tests got `should` at 0.82 and 0.90, so they went straight under **Should fix**. I got a tidy list of small fixes, and the important question stayed open.

I kept the file format and replaced that rule with two yes-or-no rules, also shortened here:

```yaml
finding.breaks_requirement:
  type: bool
  instructions: Does the stated case materially fail an explicit requirement?
  criteria:
    true: The case shows an explicit requirement is not met in a material way
    false: No material requirement failure, such as a wording improvement or cleanup
  violation: true

finding.harms_users:
  type: bool
  instructions: Does the finding describe a concrete case where the change causes incorrect behavior?
  criteria:
    true: A stated trigger results in incorrect behavior, such as lost data or a failed operation
    false: No incorrect behavior follows from the stated case, as with test duplication
  violation: true
```

Neither rule asks how serious the finding is. Each asks what happens in the case it describes, and `violation: true` marks yes as the answer that means trouble. The reviewer's instructions then decide the heading:

- **Either question scores 0.8 or higher for yes:** **Must fix**.
- **Both score 0.2 or lower for yes:** **Should fix**.
- **Anything else**: severity stays pending. If a pending finding could change whether I'd ship, it now comes before cleanup in the verdict.

None of these headings blocks a merge. The score decides where a finding goes in the report. I decide what has to be fixed before the change ships.

Here are the findings from the opening again. The old column shows the chosen label and its score. The two new columns show scores for yes from a replay of those findings:

| Finding               | Old rule                      | Fails a requirement? | Incorrect behavior? | New heading    |
| --------------------- | ----------------------------- | -------------------- | ------------------- | -------------- |
| Banner regression     | `must` 0.78, so **Uncertain** | 0.89                 | 0.97                | **Must fix**   |
| First duplicate test  | `should` 0.82, **Should fix** | 0.09                 | 0.01                | **Should fix** |
| Second duplicate test | `should` 0.90, **Should fix** | 0.05                 | 0.00                | **Should fix** |

The TODO comment from the first post gets an answer now, too. Back then, `d3` was sure the comment broke a rule but couldn't say how serious that was. When I ran the two new questions on it, both came back as a clear no, at 0.01 and 0.00. That makes it a **Should fix**.

I replayed the new checks on 16 archived draft findings. The old rule left 13 without a severity; the new pair left six. It put the banner regression under **Must fix**, but it also put two findings about jargon there.

Having fewer unanswered questions isn't the same as having better judgment. I still want the report to show the case, not just the heading.

## A rule is only as good as the evidence it gets

The decision model doesn't see a whole rule. It gets `instructions` and `criteria`. Two other lines, `snippet` and `context`, are notes to the reviewing LLM about what to copy out of the code and send along. Here's one of three rules I added, shortened:

```yaml
claim.supported:
  snippet: One factual sentence from the diff, a doc or the PR description, verbatim.
  context: The source lines it relies on, verbatim, with path:line.
  type: bool
  instructions: Does the context support everything this sentence says?
  criteria:
    true: The context supports the whole sentence
    false: The sentence says more than the context, or contradicts it
  violation: false
```

A claim can say a cache updates within a minute; the polling code can show that it keeps the old value if a fetch fails. That is a small comparison a decision model can make. It still needs the reviewer to find and send the right code.

The other two new rules work the same way. One compares changed code with the closest code doing the same job, and the other looks at what happens when a failure reaches its caller. Together with the severity split, that took the file from nine rules to thirteen.

I also narrowed some existing rules. The scope rule looks at code changes, not paragraphs that explain a design. For a documented shortcut, the reviewer sends the lines that state the limit and when to replace it, not the whole pull request. Describing what an AI tool does isn't, by itself, an instruction for the reviewer to follow.

The LLM-only reviewer got a shorter instruction file, too. It now explicitly checks what happens when a failure keeps recurring, compares nearby implementations, and reads the docs the change might have made stale. Neither reviewer needed a new tool to do those things.

## I planted a bug to see where they'd put it

I made a small inventory function with a known bug. It was meant to subtract the number of units sold and stop at zero, but it used `min` instead of `max`. With five units on hand and two sold, the function returned zero instead of three. Two tests checked exactly the same case: zero units on hand, zero sold. Both passed.

I gave the same task to both reviewers. Both found the bug, called it **Must fix**, and gave the case that proved it. Both also caught the duplicate tests, but the decision reviewer still left their severity pending. This time the verdict put the wrong inventory count first.

I also went back to the original Relay draft. Both reviewers flagged a missing fallback in the Relay variant that sends code reviews to their own model: if the decision model is down, a fresh review request never reaches the review model. The LLM-only reviewer caught the original timeout wording again. The decision reviewer pointed out a separate cost: Relay can wait for the decision model more than once in a planning turn. In that rerun, the decision model was **Uncertain** on 18 of 30 claim checks, counting retries. The reviewing LLM also disputed two flags. I'd rather save the claim check for claims that would change what a reader does.

## Eight real reviews later, it's better but not fixed

The update helped with the problem I started with: important findings were easier to spot. In the first seven paired reviews, the decision reviewer put none of its 16 findings under **Must fix**. In the next eight, it put eight of 26 there, though ten others still had no settled severity. Of the eight, six were treated as blockers, one was downgraded, and one turned into a documented limit. That's why I don't want a **Must fix** to block a merge on its own. One of the six led to a fix for a misleading metric: the code sampled crashes but not page loads, so dividing crashes by loads made the app look healthier than it was. The reviewing LLM traced the two code paths; the new severity checks put the finding at the top of the report. These were different changes, not a test of both versions on the same code.

The two severity questions didn't pull equal weight. The question about incorrect behavior drove every useful **Must fix** call I could trace. The explicit-requirement question stayed uncertain even when a latency check used the 90th percentile and the requirement named the 95th. The mismatch was clear; whether it should block the rollout was a separate question.

I made three smaller changes to the decision reviewer after reading the reports:

- **It reads the automated build and test results.** In one review, a rule flagged a difference from nearby code. The reviewing LLM dismissed it as harmless at runtime, but the type check had failed on that very line. The reviewer now looks up the build results for the exact commit when it can.
- **It asks the decision model two fewer questions.** One was whether a draft finding was concrete; the other was where the content of a flagged comment should go. In the traces I could inspect, the first check passed every draft and the second never picked a destination. The reviewing LLM still has to give a concrete case and say what to do with the comment. That leaves eleven rules in the file.
- **It no longer asks for comments it would flag.** When a shortcut's limit isn't documented, the reviewer now asks for the pull request description or commit message to say what the limit is and when to revisit it. Before, it could ask for a new code comment that its own rules don't allow.

I haven't tried those three changes on a new review yet.

## The clearest gain was what the review put first

I can't tell from these fifteen reviews whether adding a decision model helps find more bugs. The serious findings I could trace came from an LLM following the code from one file to the next. What I could see was how the revised checks changed which findings I saw first.

The crash metric shows it best. Both reviewers noticed that crashes were sampled and page loads weren't. `llm-reviewer` mentioned it in the last line of its report, next to the things it hadn't checked. `decision-reviewer` made it finding number one, under **Must fix**. It was the same problem in the same change, and only one report made it hard to miss.

The revised rule gave `d3` a narrower judgment to make. "How severe is this?" got a clear answer in 3 of 30 checks. "Does this case cause incorrect behavior?" got one in 10 of the 15 I could trace. If you put a decision model in your own reviewer, give it one concrete case, the evidence for it, and a question it can answer with yes or no.

It doesn't replace the plain reviewer. In the last eight reviews, `llm-reviewer` found most of the problems that got fixed. `decision-reviewer` added fewer, but some were serious and appeared only in its report. That's why I still run both.

I don't need the two reports to agree. I need the problem that matters to be the first thing I read.
