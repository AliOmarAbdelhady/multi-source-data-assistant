# Multi-Source Intelligent Data Assistant

An agentic assistant for a fictional online store, **NovaCart**. It classifies each question, routes it to
document retrieval (RAG) or data querying (SQL), writes an answer from the evidence, and has a separate Judge
Agent check that answer. Rejected answers go back to the stage that caused the problem, for at most 3 attempts.

> **Status: planning only.** No code, documents or dataset exist yet. Commands under "Planned usage" will work
> once the phases in [docs/PLAN.md](docs/PLAN.md) are done.

## How it works

```text
question -> classify intent -+-> RAG tool (3 PDFs, FAISS) ---+
                             +-> SQL tool (CSV, DuckDB) -----+-> generate answer -> Judge
                             +-> out of scope: polite decline                         |
                                                                                      |
                  approved ................................. return answer <----------+
                  rejected, attempts left .................. retry retrieval, SQL or answer
                  rejected, 3 attempts used ................ best answer + "not fully verified" notice
```

## Where things are

| File | Read it for |
|---|---|
| [AGENTS.md](AGENTS.md) | Start here if you are the coding agent |
| [RULES.md](RULES.md) | Hard rules and scope limits |
| [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md) | The assignment as numbered, checkable requirements |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Workflow, state, modules, retry logic |
| [docs/DATA_PLAN.md](docs/DATA_PLAN.md) | Shared store facts, the 3 documents, the dataset, Orca steps |
| [docs/PLAN.md](docs/PLAN.md) | Step-by-step phases, each with a finish check |

## Planned dependencies

Python 3.12 and: `langgraph`, `langchain-groq`, `langchain-text-splitters`, `sentence-transformers`,
`faiss-cpu`, `duckdb`, `pandas`, `pypdf`, `reportlab`, `pydantic`, `python-dotenv`, `pytest`.
Phase 1 pins the versions in `requirements.txt`.

## Planned usage

```bash
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env          # then add your Groq API key

python build_index.py         # build the vector index from the 3 PDFs
python main.py                # interactive questions
python main.py "What is the total revenue from completed orders?"
python main.py --trace "How long do I have to return a laptop?"
python -m pytest
```

`--trace` prints the intent, evidence, Judge scores, feedback and retries.
