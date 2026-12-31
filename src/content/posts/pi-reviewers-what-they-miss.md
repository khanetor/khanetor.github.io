---
author: Kha Nguyen
pubDatetime: 2027-01-01T00:00:00.000+07:00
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

In that same review, it also found a regression that could show a banner to visitors who shouldn't see it. The duplicate tests went under **Should fix**. The regression went under **Uncertain**. In the report's closing verdict, the tests came first — and that's the line my eye goes to first, every time.

The reviewer found and explained the bug. It just didn't put it where I'd look first.

If you build a reviewer like this, here's the part I'd copy: don't ask the decision model how serious a finding is. Ask it narrow yes-or-no questions about one concrete case. That got me clear answers far more often. It didn't get me a ranking, and I'll come back to that.

I usually run `decision-reviewer` next to a second reviewer, `llm-reviewer`, where one LLM does the whole review without a decision model. I went back through the first seven runs that used both, rewrote the rules that didn't work, and tested the result on a small function with a known bug. Then I looked at how it held up in eight more reviews, which makes fifteen in all. The previous post has [all the files and setup steps](/posts/pi-review-subagents/#set-it-up-yourself) if you want to try it yourself.

![Pi sends one review request to two reviewers. The decision-reviewer's report lists the duplicate tests under Should fix but the banner regression only under Uncertain, so the report's closing verdict names the tests first](@/assets/images/pi-reviewers-what-they-miss.svg)

## Each reviewer caught something the other one missed

In each of those first seven runs, I'd asked both reviewers to look at the same change. I checked the reports against the drafts or code they actually reviewed, not the versions after the fixes. I didn't count agreement as proof that a finding was right, or a merged pull request as proof that the reviewer had found everything.

One of those runs was on my post about [Relay](/posts/pi-virtual-model-relay/), my setup for switching models mid-task. `llm-reviewer` caught an inaccurate description of timeouts. I'd made it sound like one timeout would stop Relay from asking its decision model again, but it can ask again later in the same turn. `decision-reviewer` caught a different mistake: I used the same name for the coding model in two versions of Relay, but the versions pointed to different models. That finding came from its LLM reading the code, not from a rule that knew anything about model names.

On the banner change, one reviewer traced a mismatch between the redirect and the caching decision. The other followed a request without a visitor ID and found that the banner could still appear. Both were worth bringing up, and neither report alone had both. They also independently flagged one of the duplicate tests. I only needed to read that finding once.

The runs show me what I got by using the two together. They don't tell me how much of the difference came from the decision model: the two setups used different language models, and in one run I gave one reviewer a more specific task.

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

That's a lot to pack into one decision. `d3` has to weigh everything at once and settle on one label, and the label only counts if its score reaches 0.8, the same cutoff as in the previous post. In 27 of 30 severity checks across those seven runs, counting retries, no label got there and the answer came back **Uncertain**. The only label that ever made it was **Should fix**.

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
- **Anything else:** severity stays pending. If a pending finding could change whether I'd ship, it now comes before cleanup in the verdict.

None of these headings blocks a merge. The score decides where a finding goes in the report. I decide what has to be fixed before the change ships.

Here are the findings from the opening again. The old column shows the chosen label and its score. The two new columns show scores for yes from a replay of those findings:

| Finding               | Old rule                      | Fails a requirement? | Incorrect behavior? | New heading    |
| --------------------- | ----------------------------- | -------------------- | ------------------- | -------------- |
| Banner regression     | `must` 0.78, so **Uncertain** | 0.89                 | 0.97                | **Must fix**   |
| First duplicate test  | `should` 0.82, **Should fix** | 0.09                 | 0.01                | **Should fix** |
| Second duplicate test | `should` 0.90, **Should fix** | 0.05                 | 0.00                | **Should fix** |

Those three were part of a replay of 16 archived draft findings. The old rule left 13 of them without a severity; the new pair left six.

The TODO comment from the previous post gets an answer now, too. Back then, `d3` was sure the comment broke a rule but couldn't say how serious that was. I wrote up the finding myself and ran just the two new severity checks. Both came back as a clear no, at 0.01 and 0.00, which would put it under **Should fix**.

Having fewer unanswered questions isn't the same as having better judgment, though. In the replay, the new questions also put two findings about jargon under **Must fix**. I still want the report to show the case, not just the heading.

## A rule is only as good as the evidence it gets

The decision model doesn't see a whole rule. It gets `instructions` and `criteria`. Two other lines, `snippet` and `context`, are notes to the LLM inside `decision-reviewer` about what to copy out of the code and send along. Here's one of three rules I added, shortened:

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

The other two new rules work the same way. One compares changed code with the closest code doing the same job, and the other looks at what happens when a failure reaches its caller. With the severity split, that took the file from nine rules to thirteen. I also narrowed a few older rules that flagged things they shouldn't, and gave `llm-reviewer` a shorter instruction file that asks for the same kind of comparisons.

## I planted a bug to see where they'd put it

I made a small inventory function with a known bug. It was meant to subtract the number of units sold and stop at zero, but it used `min` instead of `max`. With five units on hand and two sold, the function returned zero instead of three. Two tests checked exactly the same case: zero units on hand, zero sold. Both passed.

I gave the same task to both reviewers. Both found the bug, called it **Must fix**, and gave the case that proved it. Both also caught the duplicate tests, but `decision-reviewer` still left their severity pending. This time its verdict put the inventory bug first.

The new claim check did less well. When I reran both reviewers on the original Relay draft, `d3` was **Uncertain** on 18 of 30 claim checks, counting retries. I'd rather save that check for claims that would change what a reader does.

## Eight real reviews later, it's better but not fixed

Important findings were easier to spot in these eight. In the first seven reviews, `decision-reviewer` didn't put any of its 16 findings under **Must fix**. In the next eight, it put eight of 26 there. Six held up as blockers. One was downgraded and one became a documented limit, which is why I don't want **Must fix** to block a merge on its own.

Ten of the 26 findings still had no settled severity. And the two batches covered different changes, so this wasn't a controlled test.

The two severity questions didn't pull equal weight. The question about incorrect behavior drove every useful **Must fix** call I could trace. The explicit-requirement question stayed uncertain even when a latency check used the 90th percentile and the requirement named the 95th. The mismatch was clear; whether it should block the rollout was a separate question.

I made three smaller changes to `decision-reviewer` after reading the reports:

- **It reads the automated build and test results.** In one review, a rule flagged a difference from nearby code. The LLM dismissed it as harmless at runtime, but the type check had failed on that very line. The reviewer now looks up the build results for the exact commit when it can.
- **It asks the decision model two fewer questions.** One was whether a draft finding was concrete; the other was where the content of a flagged comment should go. In the traces I could inspect, the first check passed every draft and the second never picked a destination. The LLM still has to give a concrete case and say what to do with the comment. That leaves eleven rules in [the file](/posts/pi-review-subagents/#the-files).
- **It no longer asks for comments it would flag.** When a shortcut's limit isn't documented, the reviewer now asks for the pull request description or commit message to say what the limit is and when to revisit it. Before, it could ask for a new code comment that its own rules don't allow.

I checked those changes in seven more reviews. Both reviewers used the same newer language model for those runs, so I kept them separate from the original fifteen. In that spot check, `decision-reviewer` reported a failed automated build and test run, and didn't ask for any new shortcut comments. None of the seven showed it catching the kind of type check failure that prompted the change.

Those seven also showed me a new problem. Of their 106 findings, 58 landed under **Must fix**, and one report put 16 of its 18 there. Some of these reviews covered a whole codebase and the language model had changed, so I can't say what caused it. But when more than half the list is a **Must fix**, the heading stops telling me what to read first.

## The clearest gain was what the review put first

I can't tell from these fifteen reviews whether adding a decision model helps find more bugs. The serious findings I could trace came from an LLM following the code from one file to the next. What I could see was how the revised checks changed which findings I saw first.

One misleading metric shows it best. The code sampled crashes but not page loads, so dividing crashes by loads made the app look healthier than it was. Both reviewers noticed. `llm-reviewer` mentioned it in the last line of its report, next to the things it hadn't checked. `decision-reviewer` made it finding number one, under **Must fix**, and the metric was fixed. Same bug, two reports, but only one put it where I'd see it first.

The revised rule gave `d3` a narrower judgment to make. "How severe is this?" got a clear answer in 3 of 30 checks. "Does this case cause incorrect behavior?" got one in 10 of the 15 I could trace. If you put a decision model in your own reviewer, give it one concrete case, the evidence for it, and a question it can answer with yes or no.

What those answers don't give you is a ranking. My questions ask whether something breaks, not how badly. In one of the later reports, a crash and a misleading error message both ended up under **Must fix**. With a handful of findings, I can live with that. With 18, I'm back to sorting the list myself, and that's the next thing I want to fix.

`decision-reviewer` doesn't replace the plain reviewer. In the second batch of eight, `llm-reviewer` found most of the problems that got fixed. The one with `d3` added fewer, but some were serious and appeared only in its report. That's why I still run both.

I don't need the two reports to agree. I need the problem that matters to be the first thing I read.
