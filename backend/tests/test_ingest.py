import fitz
import pytest

from ingest import ScannedPdfError, chunk_pages, parse_pdf

LONG = "The regulated entity shall maintain a board approved policy and review it annually. " * 3


def make_pdf(path, page_texts):
    doc = fitz.open()
    for t in page_texts:
        page = doc.new_page()
        page.insert_textbox(fitz.Rect(50, 50, 550, 780), t, fontsize=11)
    doc.save(path)
    doc.close()


def test_parse_keeps_page_numbers(tmp_path):
    p = tmp_path / "c.pdf"
    make_pdf(p, [f"Page one. {LONG}", f"Page two. {LONG}"])
    pages = parse_pdf(p)
    assert [n for n, _ in pages] == [1, 2]
    assert "Page two" in pages[1][1]


def test_scanned_pdf_rejected(tmp_path):
    p = tmp_path / "scan.pdf"
    make_pdf(p, ["", ""])  # no extractable text
    with pytest.raises(ScannedPdfError):
        parse_pdf(p)


def test_chunking_overlaps_and_marks_pages():
    pages = [(i, f"text {i}") for i in range(1, 8)]
    chunks = chunk_pages(pages, size=3, overlap=1)
    assert [(a, b) for a, b, _ in chunks] == [(1, 3), (3, 5), (5, 7)]
    assert "[[PAGE 3]]" in chunks[0][2] and "[[PAGE 3]]" in chunks[1][2]


def test_chunking_single_page():
    assert [(a, b) for a, b, _ in chunk_pages([(1, "x")])] == [(1, 1)]
