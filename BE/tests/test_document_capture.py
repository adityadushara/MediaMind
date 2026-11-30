from collections.abc import Callable

import pytest

from app.services.document_capture import (
    MAX_DOCUMENT_BYTES,
    CapturedDocument,
    DocumentCaptureError,
    validate_document,
)


@pytest.fixture
def pdf_content() -> bytes:
    header = b"%PDF-1.7\n"
    catalog = b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n"
    pages = b"2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\n"
    xref = len(header + catalog + pages)
    return (
        header + catalog + pages
        + b"xref\n0 3\n0000000000 65535 f \n"
        + f"{len(header):010} 00000 n \n{len(header + catalog):010} 00000 n \n".encode("ascii")
        + f"trailer\n<< /Size 3 /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode("ascii")
    )


def test_pdf_is_validated_as_an_attachment_without_preview(pdf_content: bytes) -> None:
    assert validate_document(r"C:\fakepath\Reading list.PDF", pdf_content) == CapturedDocument(
        "Reading list.PDF", "Reading list", "pdf", "application/pdf", None
    )
    assert validate_document("list.pdf", pdf_content.replace(b"%PDF-1.7", b"%PDF-2.0")).preview is None


@pytest.mark.parametrize("filename", ["/home/user/private/reading.txt", r"C:\fakepath\reading.txt"])
def test_text_preserves_unicode_and_newlines_without_rewriting_original(filename: str) -> None:
    original = "\ufeffCafé 📚\r\nNext\tline\n".encode("utf-8")
    assert validate_document(filename, original) == CapturedDocument(
        "reading.txt", "reading", "txt", "text/plain", "Café 📚\r\nNext\tline\n"
    )
    assert original == "\ufeffCafé 📚\r\nNext\tline\n".encode("utf-8")


def test_display_filename_cannot_include_path_components_or_control_characters() -> None:
    result = validate_document("../private\\Quarterly\u202E\rnotes?.txt", b"Notes")
    assert result.filename == "Quarterly__notes_.txt"
    assert result.title == "Quarterly__notes_"


def test_filename_is_bounded_without_losing_extension() -> None:
    result = validate_document("A" * 300 + ".txt", b"Notes")
    assert len(result.filename) == 255
    assert result.filename == result.title + ".txt"


def test_preview_is_bounded_by_characters_and_file_size_limit_is_inclusive() -> None:
    result = validate_document("notes.txt", "📚".encode("utf-8") * (MAX_DOCUMENT_BYTES // 4))
    assert result.preview == "📚" * 2_000
    with pytest.raises(DocumentCaptureError, match="5 MiB"):
        validate_document("notes.txt", b"x" * (MAX_DOCUMENT_BYTES + 1))


@pytest.mark.parametrize(
    "filename, content, message",
    [
        ("secret/path.bin", b"Looks like text", "Unsupported document type"),
        ("notes.pdf.exe", b"Looks like text", "Unsupported document type"),
        ("notes.txt", b"", "empty"),
        ("notes.txt", b"\xef\xbb\xbf \t\r\n", "empty"),
        ("notes.pdf", b"This is not a PDF.", "PDF is corrupt"),
        ("notes.pdf", b"%PDF-1.7\nno trailer\n%%EOF\n", "PDF is corrupt"),
        ("notes.pdf", b"%PDF-1.7\nxref\nstartxref\n9999999\n%%EOF\n", "PDF is corrupt"),
        ("notes.txt", b"\x89PNG\r\n\x1a\n", "UTF-8 plain text"),
        ("notes.txt", b"text\x00\x1b", "UTF-8 plain text"),
        ("notes.txt", "Text\u0085".encode("utf-8"), "UTF-8 plain text"),
        ("notes.txt", b"x" * 3_000 + b"\xff", "UTF-8 plain text"),
    ],
)
def test_validation_reports_safe_errors(filename: str, content: bytes, message: str) -> None:
    with pytest.raises(DocumentCaptureError, match=message) as error:
        validate_document(filename, content)
    assert filename not in str(error.value)


@pytest.mark.parametrize(
    "alter",
    [
        lambda pdf: b"prefix" + pdf,
        lambda pdf: pdf.removesuffix(b"%%EOF\n"),
        lambda pdf: pdf + b"trailing data",
        lambda pdf: pdf.replace(b"\nxref\n", b"\nfake\n"),
        lambda pdf: pdf.replace(b"startxref\n", b"startxref\n0\n"),
    ],
)
def test_pdf_requires_a_header_and_consistent_terminal_markers(
    pdf_content: bytes, alter: Callable[[bytes], bytes]
) -> None:
    with pytest.raises(DocumentCaptureError, match="PDF is corrupt"):
        validate_document("notes.pdf", alter(pdf_content))


@pytest.mark.parametrize("prefix", [b"", b"\xef\xbb\xbf"])
def test_pdf_cannot_be_submitted_as_text(pdf_content: bytes, prefix: bytes) -> None:
    with pytest.raises(DocumentCaptureError, match="UTF-8 plain text"):
        validate_document("notes.txt", prefix + pdf_content)
