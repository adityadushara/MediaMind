import ntpath
import re
import unicodedata
from codecs import BOM_UTF8
from dataclasses import dataclass


MAX_DOCUMENT_BYTES = 5 * 1024 * 1024
_MAX_FILENAME_CHARS = 255
_MAX_PREVIEW_CHARS = 2_000
_PDF_HEADER = re.compile(rb"%PDF-(?:1\.[0-7]|2\.0)[ \t]*[\r\n]")
_PDF_TRAILER = re.compile(
    rb"[\r\n]startxref[ \t]*[\r\n]+[ \t]*([0-9]{1,10})[ \t]*[\r\n]+%%EOF\Z"
)
_PDF_XREF_TARGET = re.compile(rb"(?:xref|[0-9]{1,10}[ \t]+[0-9]{1,10}[ \t]+obj)(?=[\t\n\f\r ])")
_TEXT_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]")


class DocumentCaptureError(ValueError):
    """A validation failure whose message is safe to display to the uploader."""


@dataclass(frozen=True)
class CapturedDocument:
    filename: str
    title: str
    extension: str
    mime_type: str
    preview: str | None


def validate_document(filename: str, content: bytes) -> CapturedDocument:
    """Validate original attachment bytes without reading or rewriting a PDF's contents."""
    stem, suffix = ntpath.splitext(ntpath.basename(filename).strip())
    extension = suffix[1:].lower()
    if extension not in {"pdf", "txt"}:
        raise DocumentCaptureError("Unsupported document type. Upload a PDF or UTF-8 text (.txt) file.")

    title = "".join(
        "_" if char in '<>:"|?*' or unicodedata.category(char) in {"Cc", "Cf", "Cs"} else char
        for char in stem[: _MAX_FILENAME_CHARS - len(suffix)]
    ).strip().rstrip(" .")
    if not title:
        raise DocumentCaptureError("The document needs a filename.")
    display_name = title + suffix

    if len(content) > MAX_DOCUMENT_BYTES:
        raise DocumentCaptureError("The document exceeds the 5 MiB limit.")
    if not content:
        raise DocumentCaptureError("The document is empty.")

    if extension == "pdf":
        header = _PDF_HEADER.match(content)
        trimmed = content.rstrip(b" \t\r\n\f")
        trailer = _PDF_TRAILER.search(trimmed, max(0, len(trimmed) - 1024))
        if header and trailer:
            xref = int(trailer[1])
            if header.end() <= xref < trailer.start() and _PDF_XREF_TARGET.match(content, xref):
                return CapturedDocument(display_name, title, extension, "application/pdf", None)
        raise DocumentCaptureError("The PDF is corrupt or incomplete.")

    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise DocumentCaptureError("The text file must contain valid UTF-8 plain text.") from None
    text_start = len(BOM_UTF8) if content.startswith(BOM_UTF8) else 0
    if _PDF_HEADER.match(content, text_start) or _TEXT_CONTROL.search(text):
        raise DocumentCaptureError("The text file must contain valid UTF-8 plain text.")
    if not text.strip():
        raise DocumentCaptureError("The text file is empty.")
    return CapturedDocument(display_name, title, extension, "text/plain", text[:_MAX_PREVIEW_CHARS])
