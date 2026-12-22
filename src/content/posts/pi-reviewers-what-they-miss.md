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

My `decision-reviewer` told me to remove two duplicate tests. It also found a regression that could show a banner to visitors who shouldn't see it. The duplicate tests went under **Should fix**. The regression went under **Uncertain**. In the report's closing verdict, the tests came first — and that's the line my eye goes to first, every time.

The reviewer found and explained the bug. It just didn't put it where I'd look first.

This follows up on [Two code reviewers in Pi: who gets the final say?](/posts/pi-review-subagents/), where `llm-reviewer` lets one language model do the whole review and `decision-reviewer` gives a small decision model the last word on fixed questions. I went back through the saved runs that used both, changed what didn't work, and tested the result on a small function with a known bug. Then I looked at how it held up in eight more reviews.

![Pi sends one review request to two reviewers. The decision-reviewer's report lists the duplicate tests under Should fix but the banner regression only under Uncertain, so the report's closing verdict names the tests first](@/assets/images/pi-reviewers-what-they-miss.svg)

## Two reads, not two votes

I found seven saved runs where I'd asked both reviewers to look at the same change. I checked the reports against the drafts or code they actually reviewed, not the versions after the fixes. I didn't count agreement as proof that a finding was right, or a merged pull request as proof that the reviewer had found everything.

On [the Relay post](/posts/pi-virtual-model-relay/), the LLM-only reviewer caught an inaccurate description of timeouts. I'd written it as if a timeout meant the planner would have to make the first edit. The router can ask again later in the same turn. The other reviewer caught a different mistake: I used the same name for the coding model in two versions of Relay, but the versions pointed to different models. That finding came from its LLM reading the code, not from a rule that knew anything about model names.

On the banner change, one reviewer traced a mismatch between the redirect and the caching decision. The other followed a request without a visitor ID and found that the banner could still appear. Both were worth bringing up, and neither report alone had both. They also independently flagged one of the duplicate tests. I only needed to read that finding once.

The runs show me what I got by using the two together. They don't tell me how much of the difference came from the decision model: the two setups use different language models, and in one run I gave one reviewer a more specific task.

## Ask about the case, not the severity

My original severity rule asked the local model for one of three labels: **Must fix**, **Should fix**, or **Nice to have**. The answer came back **Uncertain** in 27 of 30 severity checks across the seven runs, counting retries. The only label it ever chose with enough confidence was **Should fix**. That is how a report ends up giving me a tidy list of small fixes while leaving the important question open.

I kept the same rule format and replaced that one question with two:

1. Does the case show that the change fails to meet an explicit requirement in a material way?
2. Does the case show incorrect behavior in use or during the intended rollout?

Running the banner regression through them:

1. Fails an explicit requirement? No — nothing in the requirements mentions the banner.
2. Incorrect behavior in use? Yes, with a score of 0.91 — a request without a visitor ID still gets the banner.

If either answer comes back yes with a score of at least 0.8 — the same cutoff as in the first post — the prompt tells the reviewer to put the finding under **Must fix**. Two equally confident nos make it **Should fix**. Otherwise severity stays pending. The tool still turns scores into verdicts; the report instructions tell the reviewer where to put them. If a pending finding could change whether I'd ship, it now comes before cleanup in the verdict.

I replayed the new checks on 16 archived draft findings. The old rule left 13 without a severity; the new pair left six. It put the banner regression under **Must fix**, but it also put two findings about jargon there.

Having fewer unanswered questions isn't the same as having better judgment. I still want the report to show the case, not just the heading.

## Give each check evidence it can use

I added checks that compare a claim with its source, compare changed code with the closest code doing the same job, and look at what happens when a failure reaches its caller. A claim can say a cache updates within a minute; the polling code can show that it keeps the old value if a fetch fails. That is a small comparison the model can make. It still needs the reviewer to find and send the right code.

I also narrowed some existing checks. The scope rule looks at code changes, not paragraphs that explain a design. For a documented shortcut, the reviewer sends the lines that state the limit and when to replace it, not the whole pull request. Describing what an AI tool does isn't, by itself, an instruction for the reviewer to follow.

The LLM-only reviewer got a shorter instruction file, too. It now explicitly checks what happens when a failure keeps recurring, compares nearby implementations, and reads the docs the change might have made stale. Neither reviewer needed a new tool to do those things.

## What happened on a fresh run

I made a small inventory function with a known bug. It was meant to subtract the number of units sold and stop at zero, but it used `min` instead of `max`. With five units on hand and two sold, the function returned zero instead of three. Two tests checked exactly the same case: zero units on hand, zero sold. Both passed.

I gave the same task to both reviewers. Both found the bug, called it **Must fix**, and gave the case that proved it. Both also caught the duplicate tests, but the decision reviewer still left their severity pending. This time the verdict put the wrong inventory count first.

I also went back to the original Relay draft. Both reviewers flagged a missing fallback in the Relay variant that sends code reviews to their own model: if the decision model is down, a fresh review request never reaches the review model. The LLM-only reviewer caught the original timeout wording again. The decision reviewer pointed out a separate cost: Relay can wait for the decision model more than once in a planning turn. In that rerun, the decision model was **Uncertain** on 18 of 30 claim checks, counting retries. The reviewing LLM also disputed two flags. I'd rather save the claim check for claims that would change what a reader does.

## What held up in eight more reviews

The update helped with the problem I started with: important findings were easier to spot. In the first seven paired reviews, the decision reviewer put none of its 16 findings under **Must fix**. In the next eight, it put eight of 26 there. One led to a fix for a misleading metric: the code sampled crashes but not page loads, so dividing crashes by loads made the app look healthier than it was. The reviewing LLM traced the two code paths; the new severity checks put the finding at the top of the report. These were different changes, not a test of both versions on the same code.

The two severity questions didn't pull equal weight. The question about incorrect behavior drove every useful **Must fix** call I could trace. The explicit-requirement question stayed uncertain even when a latency check used the 90th percentile and the requirement named the 95th. The mismatch was clear; whether it should block the rollout was a separate question.

I made three smaller changes to the decision reviewer after reading the reports:

- **It reads the automated build and test results.** In one review, a rule flagged a difference from nearby code. The reviewing LLM dismissed it as harmless at runtime, but the type check had failed on that very line. The reviewer now looks up the build results for the exact commit when it can.
- **It asks the decision model two fewer questions.** One was whether a draft finding was concrete; the other was where the content of a flagged comment should go. In the traces I could inspect, the first check passed every draft and the second never picked a destination. The reviewing LLM still has to give a concrete case and say what to do with the comment.
- **It no longer asks for comments it would flag.** When a shortcut's limit isn't documented, the reviewer now asks for the pull request description or commit message to say what the limit is and when to revisit it. Before, it could ask for a new code comment that its own rules don't allow.

I haven't tried those three changes on a new review yet.

## How I ask for both now

I already say things like "Please review the PR with two reviewer subagents." I wrote a [Pi skill](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/skills.md) for that request instead of giving myself a slash command to remember. It tells the main agent to send the same target and requirements to both reviewers, without my argument for the patch. I get both reports and a short combined list that groups findings about the same problem without dropping the different cases. A reviewer staying silent about an issue isn't the same as disagreeing with it.

I don't need the reports to agree. I need each finding to give me enough to check it, and I need the report to put the decision that matters before the cleanup.

If you run paired reviews like these, I'd genuinely like to hear what your verdict line puts first — the case that matters, or the cleanup.
