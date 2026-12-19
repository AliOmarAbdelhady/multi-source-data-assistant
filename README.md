# Multi-Source Intelligent Data Assistant

NovaCart is a fictional online store. This English command-line assistant answers product and
policy questions from three PDFs and order questions from a CSV. A separate Judge checks each
answer against its evidence. The assistant politely declines unsupported requests.

## Setup

Install Python 3.12 and open a terminal in the project root. The PDFs and CSV are included.
Choose the commands for your system.

**macOS or Linux**

```bash
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -q -r requirements.txt
cp -n .env.example .env
```

**Windows PowerShell**

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -q -r requirements.txt
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

Create a key in the [Groq Console](https://console.groq.com/keys) and paste it after
`GROQ_API_KEY=` in `.env`. Keep the key private. The default model is `openai/gpt-oss-120b`.
You can skip the key for indexing and offline tests.

On either system, build the local search index. First use downloads
`sentence-transformers/all-MiniLM-L6-v2` from Hugging Face and requires internet access.

```bash
python build_index.py
```

## Ask a question

With the environment active, choose a command below. In interactive mode (`python main.py`),
press Enter on an empty line to exit. Each question stands alone.

```bash
python main.py --help
python main.py
python main.py "What is the total revenue from completed orders?"
python main.py --trace "What warranty comes with the Laptop Pro 14?"
```

`--trace` shows the intent and each attempt's search query, PDF pages and similarity scores,
or the SQL, result count and any error. It also shows Judge scores, feedback, suggestions
and the retry target.

| Intent | Example |
|---|---|
| RAG | How much does express delivery cost, and how long does it take? |
| SQL | How many orders are there for each order status? |
| OUT_OF_SCOPE | How many employees does NovaCart have? |

**Limits.** Ask in English and focus on one request. Each question gets one intent, even if
it spans two sources. All store data is synthetic. Questions and relevant evidence go to Groq.
Free-tier rate limits can make an answer take a minute or more. A daily limit stops the run.

## Tests

After indexing, run the offline suite. It uses local retrieval, DuckDB and scripted model replies.
It skips live checks. To prevent even a Hugging Face cache refresh, set `HF_HUB_OFFLINE=1`
in your environment after the initial model download.

```bash
python -m pytest -q
```

The optional live suite requires a Groq key and spends API quota. It prints answers, traces,
call counts and waits. It checks Judge decisions, unsupported questions and PDF answers.
It compares SQL results with independent calculations in pandas.

```bash
python -m pytest --live -s tests/test_live.py
```

## Website and Android app (optional)

Both are extras on top of the assignment. They talk to one gateway API, which runs the same workflow as `main.py`.
The Groq key stays on the computer running the gateway.

**Start the website.** Finish the setup above, then install Node.js (22.13+, 24.3+ or 26+) and
[pnpm](https://pnpm.io/installation). From the project root, with the Python environment active:

```bash
python -m pip install -q -r gateway/requirements.txt
pnpm install --frozen-lockfile
pnpm --filter @novacart/web build
python -m uvicorn gateway.main:app
```

Open http://127.0.0.1:8000. Press Ctrl+C in the terminal to stop.

**Demo mode** uses scripted replies, needs no key and spends no quota. Both clients show "Demo data".
It still needs the local embedding model that `build_index.py` downloads.

```bash
python -m uvicorn gateway.main:demo
```

Type one of these words as the question to play a scenario: `rag`, `sql`, `out`, `retry`, `search retry`, `sql retry`,
`sql error`, `table`, `long`, `unverified`, `wait`, `error`.

**Connect an Android phone.** The app needs Android 7 or newer and a 64-bit ARM phone.

1. Copy `builds/novacart.apk` to the phone, open it and allow the install. Git ignores this file, so build it first in
   a fresh clone.
2. Put the phone and computer on the same Wi-Fi and start the gateway for the local network:
   `python -m uvicorn gateway.main:app --host 0.0.0.0`. Use a trusted network, because anyone on it can then ask
   questions with your Groq quota. Allow the connection if the firewall asks.
3. Find the computer's Wi-Fi IP address. On macOS, run `ipconfig getifaddr en0`. On Windows, run `ipconfig`.
4. In the app, open the gateway settings, enter `http://<that IP>:8000`, test the connection and save.

**Build the APK** with JDK 17 and the Android SDK installed, and `JAVA_HOME` and `ANDROID_HOME` set. The result is
signed with Android's debug key, which is fine for installing directly but not for an app store.

```bash
pnpm --filter @novacart/mobile release
```

**Check the apps:** `pnpm typecheck`, `pnpm lint` and `pnpm test`.

## How it works

```text
Question -> Classify
              |-- OUT_OF_SCOPE -> Polite reply -> End
              |-- RAG -> Search PDFs ----+
              |-- SQL -> Query orders ---+-> Generate -> Judge
                                                           |-- Approved -> Return answer
                                                           |-- Rejected -> Retry the faulty stage
                                                           +-- Third rejection -> Best answer + notice
```

- **Routing.** LangGraph sends the main request to one tool. Unsupported questions skip both tools,
  generation and judging.
- **Document search (RAG).** Each page is split into chunks of up to 800 characters with up to
  150 characters of overlap to keep rules near their exceptions. Splitting prefers paragraphs,
  lines, sentences and words in that order. FAISS ranks normalized embeddings by cosine similarity.
  Answers cite the PDF filename and page.
- **SQL.** The model writes SQL for each question. DuckDB loads the CSV into memory, disables
  external access and locks its configuration. Its parser must find exactly one read-only
  `SELECT`, optionally with `WITH`. The generator gets up to 50 rows and the full row count.
- **Review.** The Judge checks whether the evidence answers the question before scoring the answer
  for relevance, correctness, completeness and evidence support. Approval requires `Approved` and
  at least 7/10 overall. A correct query can return zero rows.
- **Retries.** Missing facts in the first 4 chunks force a new search for 6, then 8 if rejected again.
  After a retry, the Judge may accept an honest statement that the documents lack the information.
  Failed or insufficient SQL always triggers rejection and targets a new query. Answer mistakes
  use the same evidence. Each retry uses Judge feedback.

After three rejected attempts, the assistant returns the highest-scoring answer, preferring the
latest in a tie, with this notice.

> Note: this answer could not be fully verified after 3 attempts.

## Data and regeneration

Gemini Neon workers coordinated through Orca wrote the Markdown sources and the order generator
using shared NovaCart facts. ReportLab renders the three PDFs in `data/documents/`.

| PDF | Contents |
|---|---|
| `01_product_information.pdf` | Products, prices, care and warranty |
| `02_shipping_and_delivery.pdf` | Processing, fees, tracking and delivery |
| `03_returns_refunds_support.pdf` | Cancellation, returns, refunds and support |

`data/structured/orders.csv` contains 1,500 synthetic orders from 2025, one product per order.
Its columns are `order_id`, `customer_id`, `product`, `category`, `quantity`, `unit_price`,
`order_date`, `order_status` and `payment_method`. Revenue is `quantity * unit_price` in USD.

Run `python scripts/check_data.py` to validate the supplied files. To regenerate them, the following
commands overwrite the CSV using seed `20250101`, render the PDFs from `data/sources/`, check
the results and rebuild the index.

```bash
python scripts/generate_orders.py
python scripts/render_documents.py
python scripts/check_data.py
python build_index.py
```

## Project structure

| Path | Purpose |
|---|---|
| `main.py`, `build_index.py` | Command line and index builder |
| `assistant/config.py`, `assistant/llm.py` | Settings and Groq client |
| `assistant/graph.py`, `assistant/state.py`, `assistant/prompts.py` | Workflow, state, output models and instructions |
| `assistant/agents/` | Classifier, generator and Judge |
| `assistant/tools/` | PDF indexing, retrieval and SQL execution |
| `data/`, `scripts/` | Sources, PDFs, orders and data utilities |
| `storage/` | Generated FAISS index and chunk metadata, ignored by Git |
| `tests/` | Offline checks and opt-in live suite |
| `gateway/` | API for the website and app, with demo mode |
| `apps/web/`, `apps/mobile/` | React website and Expo Android app |
| `packages/shared/` | Client code, types and design values used by both |

## Dependencies

[requirements.txt](requirements.txt) pins the versions for Python 3.12.

| Package | Role |
|---|---|
| `langgraph` | Routing and retries |
| `langchain-groq` | Groq model calls |
| `pydantic`, `python-dotenv` | Response validation and environment settings |
| `pypdf`, `reportlab` | PDF extraction and rendering |
| `langchain-text-splitters` | Split pages into overlapping chunks |
| `sentence-transformers`, `faiss-cpu` | Text embeddings and vector search |
| `duckdb` | Run in-memory SQL |
| `pandas`, `pytest` | Reference calculations and test execution |

The gateway adds FastAPI and Uvicorn, pinned in [gateway/requirements.txt](gateway/requirements.txt).

## Project notes

[Requirements](docs/REQUIREMENTS.md) · [Architecture](docs/ARCHITECTURE.md) ·
[Data plan](docs/DATA_PLAN.md) · [Implementation plan](docs/PLAN.md) ·
[Website and app plan](docs/APPS_PLAN.md) ·
[Rules](RULES.md) · [Agent instructions](AGENTS.md)
