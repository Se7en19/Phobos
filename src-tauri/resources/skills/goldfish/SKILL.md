---
name: goldfish
description: Use before building from a design doc, plan or spec, or when the user asks to review one. Fresh-context reviewers that never saw this conversation find what the author missed.
---

# Goldfish review

The author and the agent that wrote a plan both think it is clear. Reviewers who never saw the conversation find what that context hid. You are the elephant. Reviewers are goldfish.

Needs a subagent tool (Agent). If none exists, stop and say so: a review in the same context is not a goldfish review.

## Steps

1. **Target.** Take the document path from the user's message. If missing, ask once and stop. It costs 3 subagent runs, so if the user did not ask for a review, offer it in one line and wait.
2. **Context files.** Add local files the document links to, if they stay inside the project. Ask before adding anything outside it or any URL.
3. **Spawn 3 subagents in parallel.** Pass each only: the document's absolute path, the context file paths, its lens below, and the output rules. Do NOT pass your own summary, the conversation, or what you think the document means.
4. **Write the report** to `goldfish_review_report.md` next to the document. Never paste it in chat. Give the path and the count per severity.
5. **Stop.** The user decides which findings to apply. Do not edit the document unless asked.

## Lenses

**Reader** (read the document only, no code search). Know software, not this project. First write what the document proposes, then how the existing system works per the document, 2-5 sentences each. A section you cannot paraphrase is a Blocker. Then flag terms specific to this project that are never defined, steps that assume unstated setup, and vague claims such as "handled automatically" with no how.

**Skeptic** (document and code search). Does this need to exist now? For every new helper, module or type the document proposes, search the codebase for an equivalent and name it. Flag over-engineering, speculative features, patching a symptom instead of the root cause, and low-level code detail where architecture belongs.

**Verifier** (document and code). Check every claim about the existing code: files, functions, commands, flags and behavior. Quote what the code really says. Flag missing edge cases (duplicates, empty input, failure halfway), steps that cannot be done in the order written, and a verification plan that does not exercise the change.

## Output rules for every reviewer

- Read-only. Never edit, write or run builds.
- Plain, direct findings. No praise, no filler, no narration of tool use.
- Each finding: severity (Blocker, Major, Nit), a citation (section heading or short quote), the problem, and a concrete fix.
- Blocker and Major need a citation that can be checked. Otherwise mark them `unverified`.
- If nothing is found, say "No findings" and still give the Reader's paraphrase.

## Report layout

Merge duplicates across lenses. Order Blockers, Majors, Nits. Put the Reader's two paraphrases first so the author can compare them with the intent. List any reviewer that failed as `<lens>: not run`.
