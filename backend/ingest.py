"""PDF ingest (FR1): page-by-page text with page numbers, plus section chunking."""
import hashlib
from pathlib import Path

import pymupdf as fitz  # PyMuPDF (the bare `fitz` name is deprecated)

MIN_CHARS_PER_PAGE = 80  # below this on average, the PDF is probably a scan


class ScannedPdfError(ValueError):
    pass


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    return sha256_bytes(path.read_bytes())


def _extract_pages(doc) -> list[tuple[int, str]]:
    pages = [(i + 1, page.get_text("text", sort=True)) for i, page in enumerate(doc)]
    if not pages:
        raise ScannedPdfError("PDF has no pages")
    avg = sum(len(t.strip()) for _, t in pages) / len(pages)
    if avg < MIN_CHARS_PER_PAGE:
        raise ScannedPdfError(
            f"Only {avg:.0f} characters per page on average: likely a scanned image. "
            "Choose a text-based PDF.")
    return pages


def parse_pdf_bytes(data: bytes) -> list[tuple[int, str]]:
    """Return [(page_no starting at 1, text)] from raw PDF bytes. Raises ScannedPdfError if not selectable."""
    with fitz.open(stream=data, filetype="pdf") as doc:
        return _extract_pages(doc)


def parse_pdf(path: Path) -> list[tuple[int, str]]:
    """Return [(page_no starting at 1, text)]. Raises ScannedPdfError if text is not selectable."""
    with fitz.open(path) as doc:
        return _extract_pages(doc)


def chunk_pages(pages: list[tuple[int, str]], size: int = 3, overlap: int = 1) -> list[tuple[int, int, str]]:
    """Windows of `size` pages overlapping by `overlap`. Text carries [[PAGE n]] markers so the
    LLM can cite page numbers. Returns [(first_page, last_page, text)]."""
    step = max(1, size - overlap)
    chunks = []
    for i in range(0, len(pages), step):
        window = pages[i:i + size]
        text = "\n".join(f"[[PAGE {n}]]\n{t.strip()}" for n, t in window)
        chunks.append((window[0][0], window[-1][0], text))
        if i + size >= len(pages):
            break
    return chunks
