"""Check page provenance and retrieval against the real NovaCart index."""

from pathlib import Path

import pytest
from pypdf import PdfReader

from assistant import config
from assistant.tools.rag_index import load_index
from assistant.tools.rag_tool import retrieve


def test_index_covers_every_page() -> None:
    index, chunks = load_index()
    pages = {
        (path.name, number): page.extract_text()
        for path in config.DOCUMENTS_DIR.glob("*.pdf")
        for number, page in enumerate(PdfReader(path).pages, 1)
    }
    assert len({name for name, _ in pages}) == 3
    assert index.ntotal == len(chunks)
    assert {(chunk["document"], chunk["page"]) for chunk in chunks} == set(pages)
    for chunk in chunks:
        assert 0 < len(chunk["text"]) <= config.CHUNK_SIZE
        assert chunk["text"] in pages[chunk["document"], chunk["page"]]


def test_missing_index(tmp_path: Path) -> None:
    with pytest.raises(FileNotFoundError, match="build_index.py"):
        load_index(tmp_path)


def test_query_with_custom_limit() -> None:
    hits = retrieve("How do I track my shipment?", top_k=2)
    assert len(hits) == 2
    assert hits[0]["score"] >= hits[1]["score"]
    assert any(hit["document"] == "02_shipping_and_delivery.pdf" for hit in hits)


@pytest.mark.parametrize(("question", "document", "facts"), [
    ("How many days do I have to return a laptop?", "03_returns_refunds_support.pdf",
     ("Electronics may be returned within 14 days of delivery",)),
    ("How much does express delivery cost, and how long does it take?", "02_shipping_and_delivery.pdf",
     ("Express Delivery 1-2 business days 14.99 USD",)),
    ("Can I cancel an order that has already shipped?", "03_returns_refunds_support.pdf",
     ("Shipped, cancellation is no longer possible",)),
    ("What warranty comes with the Laptop Pro 14?", "01_product_information.pdf",
     ("warranty", "Laptop Pro 14 24 months")),
    ("Can I return an opened skincare set?", "03_returns_refunds_support.pdf",
     ("Opened Beauty products", "Skincare Set", "non-returnable unless faulty")),
])
def test_demo_facts(question: str, document: str, facts: tuple[str, ...]) -> None:
    hits = retrieve(question)
    assert len(hits) == 4
    print(question)
    for hit in hits:
        print(f"{hit['document']} p{hit['page']} {hit['score']:.5f}")
    assert any(
        hit["document"] == document
        and all(fact in " ".join(hit["text"].split()) for fact in facts)
        for hit in hits
    )
