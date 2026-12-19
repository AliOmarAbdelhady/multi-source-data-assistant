"""Build and load a page-aware NovaCart index.

Split each page independently at paragraph, line, sentence and word boundaries,
falling back to characters. The 800-character limit keeps short policies together
within MiniLM's typical input budget. Up to 150 characters overlap to retain
exceptions near a boundary. The page number always refers to the original PDF.
"""

import json
import re
from functools import cache
from pathlib import Path
from typing import TypedDict

import faiss
from langchain_text_splitters import RecursiveCharacterTextSplitter
from pypdf import PdfReader
from sentence_transformers import SentenceTransformer

from assistant import config


class Chunk(TypedDict):
    text: str
    document: str
    page: int


@cache
def embedding_model() -> SentenceTransformer:
    return SentenceTransformer(config.EMBEDDING_MODEL)


def read_chunks(directory: Path) -> list[Chunk]:
    files = sorted(directory.glob("*.pdf"))
    if len(files) != 3:
        raise ValueError(f"Expected 3 PDFs in {directory}, found {len(files)}")
    splitter = RecursiveCharacterTextSplitter(
        chunk_size=config.CHUNK_SIZE,
        chunk_overlap=config.CHUNK_OVERLAP,
        separators=list(config.CHUNK_SEPARATORS),
        keep_separator="end",
    )
    chunks = []
    for path in files:
        for number, page in enumerate(PdfReader(path).pages, 1):
            text = re.sub(r"^Page \d+\n", "", page.extract_text()).strip()
            if not text:
                raise ValueError(f"No text in {path.name}, page {number}")
            for part in splitter.split_text(text):
                chunks.append(Chunk(text=part, document=path.name, page=number))
    return chunks


def build_index(directory: Path = config.STORAGE_DIR) -> int:
    """Store normalized vectors and their corresponding chunks in the same order."""
    chunks = read_chunks(config.DOCUMENTS_DIR)
    vectors = embedding_model().encode(
        [chunk["text"] for chunk in chunks], normalize_embeddings=config.NORMALIZE_EMBEDDINGS
    )
    index = faiss.IndexFlatIP(vectors.shape[1])
    index.add(vectors)
    directory.mkdir(parents=True, exist_ok=True)
    faiss.write_index(index, str(directory / "index.faiss"))
    (directory / "chunks.json").write_text(json.dumps(chunks, indent=2), encoding="utf-8")
    return len(chunks)


def load_index(directory: Path = config.STORAGE_DIR) -> tuple[faiss.Index, list[Chunk]]:
    vectors = directory / "index.faiss"
    metadata = directory / "chunks.json"
    if not vectors.is_file() or not metadata.is_file():
        raise FileNotFoundError("Missing retrieval index. Run python build_index.py first.")
    index = faiss.read_index(str(vectors))
    chunks = json.loads(metadata.read_text(encoding="utf-8"))
    if index.ntotal != len(chunks):
        raise ValueError("Index and metadata disagree. Run python build_index.py again.")
    return index, chunks
