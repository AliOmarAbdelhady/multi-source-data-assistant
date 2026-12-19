"""Retrieve source passages by cosine similarity."""

from assistant import prompts
from assistant.llm import LLM
from assistant.config import NORMALIZE_EMBEDDINGS, TOP_K_STEPS
from assistant.tools.rag_index import Chunk, embedding_model, load_index


class SearchResult(Chunk):
    score: float


def retrieve(query: str, top_k: int = TOP_K_STEPS[0]) -> list[SearchResult]:
    """Return the highest-scoring passages with one-based page numbers."""
    if top_k < 1:
        raise ValueError("top_k must be positive")
    index, chunks = load_index()
    vector = embedding_model().encode([query], normalize_embeddings=NORMALIZE_EMBEDDINGS)
    scores, ids = index.search(vector, min(top_k, index.ntotal))
    return [SearchResult(**chunks[i], score=float(score)) for i, score in zip(ids[0], scores[0])]


def rewrite_query(llm: LLM, question: str, previous: str, feedback: str) -> str:
    data = {"question": question, "previous_query": previous, "feedback": feedback}
    query = llm(prompts.REWRITE, data, None).strip()
    if not query or query.casefold() == previous.casefold():
        return f"{previous} {feedback}".strip()
    return query
