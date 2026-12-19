"""Build the local NovaCart retrieval index."""

from assistant.config import STORAGE_DIR
from assistant.tools.rag_index import build_index

if __name__ == "__main__":
    print(f"Indexed {build_index()} chunks in {STORAGE_DIR}")
