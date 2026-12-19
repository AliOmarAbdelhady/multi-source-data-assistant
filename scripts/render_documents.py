"""Render the three NovaCart Markdown sources as paginated A4 documents."""

import re
import sys
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.pdfgen.canvas import Canvas
from reportlab.platypus import Flowable, KeepTogether, Paragraph, SimpleDocTemplate, Table

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from assistant.config import DOCUMENTS_DIR, SOURCES_DIR

DOCUMENTS = ("01_product_information", "02_shipping_and_delivery", "03_returns_refunds_support")
MARGIN = 54
STYLES = getSampleStyleSheet()
BODY = ParagraphStyle("Body", fontSize=10.5, leading=13.5, spaceAfter=6)
ITEM = ParagraphStyle("Item", parent=BODY, leftIndent=24, bulletFontSize=10, spaceAfter=3)
CELL = ParagraphStyle("Cell", fontSize=10.5, leading=13, splitLongWords=False)
BLOCK = re.compile(r"^(#{1,3}|-|[0-9]+\.)\s+(.+)$")


def inline(text: str) -> str:
    """Escape user text before adding ReportLab markup."""
    return re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", escape(text))


def make_table(lines: list[str], width: float) -> Table:
    rows = [[cell.strip() for cell in line.strip("|").split("|")] for line in lines]
    columns = len(rows[0])
    if any(len(row) != columns for row in rows):
        raise ValueError(f"Inconsistent table columns near {lines[0]}")
    if len(rows) > 1 and all(re.fullmatch(r":?-+:?", cell) for cell in rows[1]):
        del rows[1]
    cells = [[Paragraph(inline(cell), CELL) for cell in row] for row in rows]
    # Reserve the longest word and cell padding, then share the remaining width.
    minimums = [max(cell.minWidth() for cell in column) + 13 for column in zip(*cells)]
    extra = (width - sum(minimums)) / columns
    if extra < 0:
        raise ValueError(f"Table too wide for the page: {lines[0]}")
    return Table(cells, colWidths=[size + extra for size in minimums], repeatRows=1,
                 splitInRow=1, spaceAfter=8, style=[
                     ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#dce8f0")),
                     ("GRID", (0, 0), (-1, -1), 0.4, colors.grey),
                     ("VALIGN", (0, 0), (-1, -1), "TOP"),
                 ])


def parse(markdown: str, width: float) -> list[Flowable]:
    """Join wrapped lines until a blank line or the next block."""
    lines = [line.strip() for line in markdown.splitlines()]
    story = []
    i = 0
    while i < len(lines):
        line = lines[i]
        i += 1
        if not line:
            continue
        if line.startswith("|"):
            start = i - 1
            while i < len(lines) and lines[i].startswith("|"):
                i += 1
            group = [make_table(lines[start:i], width)]
            if story and isinstance(story[-1], Paragraph) and story[-1].style is BODY:
                group.insert(0, story.pop())
            while story and story[-1].getKeepWithNext():
                group.insert(0, story.pop())
            story.append(KeepTogether(group))
            continue
        match = BLOCK.match(line)
        marker, text = match.groups() if match else ("", line)
        if marker.startswith("#"):
            style = ParagraphStyle(marker, parent=STYLES[f"Heading{len(marker)}"], keepWithNext=True)
            story.append(Paragraph(inline(text), style))
            continue
        while i < len(lines) and lines[i] and not lines[i].startswith("|") and not BLOCK.match(lines[i]):
            text += " " + lines[i]
            i += 1
        bullet = marker or None
        story.append(Paragraph(inline(text), ITEM if marker else BODY, bulletText=bullet))
    return story


def page_number(canvas: Canvas, doc: SimpleDocTemplate) -> None:
    canvas.setFont("Helvetica", 9)
    canvas.drawRightString(A4[0] - MARGIN, 28, f"Page {doc.page}")


def main() -> None:
    sources = [SOURCES_DIR / f"{name}.md" for name in DOCUMENTS]
    for source in sources:
        if not source.is_file():
            raise SystemExit(f"Missing Markdown source: {source}")
    DOCUMENTS_DIR.mkdir(parents=True, exist_ok=True)
    for source in sources:
        target = DOCUMENTS_DIR / source.with_suffix(".pdf").name
        doc = SimpleDocTemplate(str(target), pagesize=A4, leftMargin=MARGIN, rightMargin=MARGIN,
                                topMargin=MARGIN, bottomMargin=MARGIN)
        # The default frame has 6 points of padding on each side.
        story = parse(source.read_text(encoding="utf-8"), doc.width - 12)
        if not story:
            raise SystemExit(f"Empty Markdown source: {source}")
        doc.build(story, onFirstPage=page_number, onLaterPages=page_number)
        print(f"Rendered {target.name} ({doc.page} pages)")


if __name__ == "__main__":
    main()
