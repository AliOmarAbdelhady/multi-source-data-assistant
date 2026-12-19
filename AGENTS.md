# AGENTS.md

Instructions for the coding agent working in this repo.

**Implementer:** GPT-6.3-Astra (`gpt-6.3-astra`), effort `medium`.
**Data workers:** Gemini Neon (`gemini-4-neon`) through Orca orchestration, Phase 2 only.
**LLM inside the finished app:** Groq API, `openai/gpt-oss-120b`.

## Before you write anything

Read `README.md`. The planning notes (`RULES.md` and `docs/`) and the Markdown sources of the PDFs are kept on the
owner's computer and are not in the public repository. If you have them, read them too.

## How to work

1. Stay within the request. Python code goes in `.py` files; notebooks are not allowed.
2. Make the change and run the checks in `README.md`. Fix problems until they pass.
3. Commit locally and report what changed, what you ran and the result.

Push only when the user asks. `README.md` and `AGENTS.md` are the only Markdown files that may be pushed.
Never commit `.env` or an API key.

## Ask the user when

- a requirement is unclear or two files disagree;
- you want a dependency, file or feature they did not ask for;
- an API key or account is needed.

Otherwise, keep going.

## The agents inside the product

| Component | LLM? | Input | Output |
|---|---|---|---|
| Intent Classification Agent | yes | question, summary of available sources | one intent + short reason |
| RAG Tool | only to rewrite the query on a retry | question, Judge feedback on a retry | chunks with document and page |
| SQL Tool | yes, writes the SQL | question, table schema, feedback on a retry | SQL + rows, or an error |
| Out-of-Scope Handler | no | none | fixed polite message |
| Response Generation Agent | yes | question, evidence, feedback on a retry | answer |
| Judge Agent | yes, separate | question, evidence, answer, attempt number | score, decision, feedback, suggestions, retry target |

`README.md` explains how they work together.

## Common mistakes to avoid

- Counting attempts inside a prompt instead of in the graph state.
- Retrying without passing the feedback on.
- Letting a SQL error crash the run or loop outside the 3-attempt limit.
- Returning the last answer instead of the best one when attempts run out.
- Letting the generated documents drift from the shared facts, such as a different return window.
