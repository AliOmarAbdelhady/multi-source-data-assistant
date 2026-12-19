"""Shared paths and settings for the NovaCart assistant."""

import os
from pathlib import Path

from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = PROJECT_ROOT / "data"
SOURCES_DIR = DATA_DIR / "sources"
DOCUMENTS_DIR = DATA_DIR / "documents"
STRUCTURED_DIR = DATA_DIR / "structured"
ORDERS_CSV = STRUCTURED_DIR / "orders.csv"
STORAGE_DIR = PROJECT_ROOT / "storage"

load_dotenv(PROJECT_ROOT / ".env")
GROQ_API_KEY = os.getenv("GROQ_API_KEY")
LLM_MODEL = os.getenv("LLM_MODEL") or "openai/gpt-oss-120b"
TEMPERATURE = 0
MAX_RATE_LIMIT_RETRIES = 3
MAX_RATE_LIMIT_WAIT_SECONDS = 60
RATE_LIMIT_MARGIN_SECONDS = 2
MAX_COMPLETION_TOKENS = 1536
REASONING_EFFORT = "low"
MAX_PARSE_RETRIES = 1

CHUNK_SIZE = 800
CHUNK_OVERLAP = 150
CHUNK_SEPARATORS = ("\n\n", "\n", ". ", " ", "")
EMBEDDING_MODEL = "sentence-transformers/all-MiniLM-L6-v2"
NORMALIZE_EMBEDDINGS = True
TOP_K_STEPS = (4, 6, 8)
SQL_ROW_LIMIT = 50

APPROVAL_THRESHOLD = 7
MAX_ATTEMPTS = 3
