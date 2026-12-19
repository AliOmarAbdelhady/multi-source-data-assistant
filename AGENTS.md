# AGENTS.md

Instructions for the coding agent working in this repo.

**Implementer:** GPT-6.3-Astra (`gpt-6.3-astra`), effort `medium`.
**Data workers:** Gemini Neon (`gemini-4-neon`) through Orca orchestration, Phase 2 only.
**LLM inside the finished app:** Groq API, `openai/gpt-oss-120b`.

## Before you write anything

Read in this order: `RULES.md`, `docs/REQUIREMENTS.md`, `docs/ARCHITECTURE.md`, `docs/DATA_PLAN.md`, `docs/PLAN.md`.
For the gateway, website or Android app, also read `docs/APPS_PLAN.md`.

The user has approved all phases, 1 to 12.

## How to work

1. Find the first phase in `docs/PLAN.md` or `docs/APPS_PLAN.md` with unticked steps, or take the one you were given.
2. Do its steps in order.
3. Run its finish check. Fix problems until it passes.
4. Tick the boxes, commit locally, and report what changed, what you ran and the result.
5. Continue to the next phase unless the user asked you to stop, or you are blocked.

Never push or add a git remote.

## Ask the user when

- an open decision at the top of `docs/PLAN.md` blocks the phase;
- a requirement is unclear or two files disagree;
- you want a dependency, file or feature the plan does not name;
- an API key or account is needed.

Otherwise, follow the plan and keep going.

## The agents inside the product

| Component | LLM? | Input | Output |
|---|---|---|---|
| Intent Classification Agent | yes | question, summary of available sources | one intent + short reason |
| RAG Tool | only to rewrite the query on a retry | question, Judge feedback on a retry | chunks with document and page |
| SQL Tool | yes, writes the SQL | question, table schema, feedback on a retry | SQL + rows, or an error |
| Out-of-Scope Handler | no | none | fixed polite message |
| Response Generation Agent | yes | question, evidence, feedback on a retry | answer |
| Judge Agent | yes, separate | question, evidence, answer, attempt number | score, decision, feedback, suggestions, retry target |

Details are in `docs/ARCHITECTURE.md`.

## Common mistakes to avoid

- Counting attempts inside a prompt instead of in the graph state.
- Retrying without passing the feedback on.
- Letting a SQL error crash the run or loop outside the 3-attempt limit.
- Returning the last answer instead of the best one when attempts run out.
- Letting the generated documents drift from the shared facts, such as a different return window.
