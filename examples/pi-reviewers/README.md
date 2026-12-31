# Two code reviewers for Pi

The files behind two posts: [how the setup works](https://khanetor.github.io/posts/pi-review-subagents/) and [what I changed after using it](https://khanetor.github.io/posts/pi-reviewers-what-they-miss/).

- `llm-reviewer`: one LLM does the whole review.
- `decision-reviewer`: an LLM investigates, and a local decision model answers fixed questions about what it finds.

I run this on Pi 1.12.0 and Ollama 0.40.26. The folders mirror `~/.pi/agent/`.

## Set it up

1. **Get the decision model.** Install [Ollama](https://ollama.com/), then run `ollama pull d3:4b` (5.6 GB).

2. **Add the subagent tool.** Follow the [Pi example's README](https://github.com/earendil-works/pi/tree/main/packages/coding-agent/examples/extensions/subagent). You only need the first block, which links `index.ts` and `agents.ts`.

3. **Add the `ponytail-review` skill**, which `llm-reviewer` builds on. Put this in the `packages` list in `~/.pi/agent/settings.json`:

   ```json
   { "source": "npm:@dietrichgebert/ponytail", "extensions": [] }
   ```

   The empty `extensions` list loads only the skills. Without it, ponytail also changes how Pi writes code in every session.

4. **Copy these files.** `-n` keeps any file you already have with the same name:

   ```bash
   git clone --depth 1 https://github.com/khanetor/khanetor.github.io.git
   mkdir -p ~/.pi/agent
   cp -Rn khanetor.github.io/examples/pi-reviewers/{agents,extensions,skills} ~/.pi/agent/
   ```

   If you already register an `ollama` provider in Pi, add the `d3:4b` entry to that extension instead of copying `ollama-model-registration.ts`.

5. **Pick your LLM.** Change the `model:` line in `agents/llm-reviewer.md` and `agents/decision-reviewer.md` to one you can use. `pi --list-models` shows them.

## Check that it works

With Ollama running, start Pi in a repository with a change to review and ask:

> Review my uncommitted changes with both reviewer subagents.

You should get two reports. The `decision-reviewer` one ends with a line like `Decision model: 26 checks, 0 violations, 10 uncertain, 0 disputed`. If it says `Review not run`, the reason is next to it. The usual cause is that Ollama isn't running or the model isn't pulled.

## Good to know

- "Read-only" is an instruction, not a lock. Both reviewers can run `bash`.
- With this setup, `d3` runs on your machine. The LLM you pick still sees your code.
- To use another decision model, change `model` in `agents/decision-reviewer.rules.yaml`. It has to be registered in Pi as a classifier.
- The rules are my preferences, such as flagging most code comments. Edit them to match yours.
