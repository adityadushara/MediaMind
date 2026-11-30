import http.client
import io
import ipaddress
import re
import socket
import ssl
import time
from dataclasses import dataclass
from email.message import Message
from html.parser import HTMLParser
from queue import Empty, Queue
from threading import BoundedSemaphore, Thread
from urllib.parse import quote, urljoin, urlsplit, urlunsplit


MAX_URL_LENGTH = 4096
MAX_REDIRECTS = 4
MAX_BODY_BYTES = 1024 * 1024
MAX_TOTAL_WIRE_BYTES = MAX_BODY_BYTES + 128 * 1024
TOTAL_TIMEOUT_SECONDS = 10.0
CONNECT_TIMEOUT_SECONDS = 3.0
MAX_PREVIEW_INPUT_CHARS = 64 * 1024
MAX_TITLE_LENGTH = 240
MAX_PREVIEW_LENGTH = 1200
REDIRECT_STATUSES = {301, 302, 303, 307, 308}
MIME_TYPES = {"text/html", "text/plain"}
FEED_MIME_TYPES = {"application/rss+xml", "application/xml", "text/xml"}
DNS_SLOTS = BoundedSemaphore(8)
DOMAIN_LABEL = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?")
AUTHORITY = re.compile(r"(?:\[[0-9a-fA-F:.]+\]|[^:\[\]]+)(?::[0-9]+)?")
IPV6_TRANSLATION_NETWORKS = tuple(
    ipaddress.IPv6Network(prefix) for prefix in ("64:ff9b::/96", "64:ff9b:1::/48")
)
IPV4_RELAY_NETWORK = ipaddress.IPv4Network("192.88.99.0/24")


class PublicCaptureError(Exception):
    def __init__(self, status_code: int, message: str):
        super().__init__(message)
        self.status_code = status_code


@dataclass(frozen=True)
class FetchedPage:
    url: str
    title: str
    content: bytes
    mime_type: str
    preview: str | None


@dataclass(frozen=True)
class _Target:
    url: str
    hostname: str
    authority: str
    port: int
    request_target: str
    secure: bool


_IPAddress = ipaddress.IPv4Address | ipaddress.IPv6Address


def _unsafe_url_characters(value: str) -> bool:
    return any(
        char == "\\" or char.isspace() or ord(char) < 32 or 127 <= ord(char) <= 159
        for char in value
    )


def _parse_target(url: str) -> _Target:
    if not url or len(url) > MAX_URL_LENGTH or _unsafe_url_characters(url):
        raise PublicCaptureError(400, "Enter a valid public HTTP or HTTPS URL.")

    try:
        parts = urlsplit(url)
        if (
            parts.scheme not in {"http", "https"}
            or not parts.hostname
            or "@" in parts.netloc
            or not AUTHORITY.fullmatch(parts.netloc)
        ):
            raise ValueError

        secure = parts.scheme == "https"
        port = 443 if secure else 80
        if parts.port is not None and parts.port != port:
            raise ValueError

        if ":" in parts.hostname:
            hostname = str(ipaddress.IPv6Address(parts.hostname))
            authority = f"[{hostname}]"
        else:
            hostname = parts.hostname.encode("idna").decode("ascii").lower().removesuffix(".")
            if len(hostname) > 253 or not all(DOMAIN_LABEL.fullmatch(label) for label in hostname.split(".")):
                raise ValueError
            authority = hostname

        path = quote(parts.path or "/", safe="/%:@!$&'()*+,;=")
        query = quote(parts.query, safe="/?%:@!$&'()*+,;=")
    except (ValueError, UnicodeError):
        raise PublicCaptureError(400, "Enter a valid public HTTP or HTTPS URL.") from None

    request_target = f"{path}?{query}" if query else path
    return _Target(
        url=urlunsplit((parts.scheme, authority, path, query, "")),
        hostname=hostname,
        authority=authority,
        port=port,
        request_target=request_target,
        secure=secure,
    )


def _remaining(deadline: float) -> float:
    remaining = deadline - time.monotonic()
    if remaining <= 0:
        raise TimeoutError
    return remaining


def _lookup(hostname: str, port: int, deadline: float) -> list[str]:
    _remaining(deadline)
    if not DNS_SLOTS.acquire(blocking=False):
        raise PublicCaptureError(503, "Public page lookup is busy. Try again later.")
    result: Queue[list[str] | OSError] = Queue(maxsize=1)

    def resolve() -> None:
        try:
            addresses = socket.getaddrinfo(
                f"{hostname}.", port, type=socket.SOCK_STREAM, proto=socket.IPPROTO_TCP
            )
            result.put([address[4][0] for address in addresses])
        except OSError as exc:
            result.put(exc)
        finally:
            DNS_SLOTS.release()

    try:
        Thread(target=resolve, daemon=True).start()
    except RuntimeError:
        DNS_SLOTS.release()
        raise PublicCaptureError(503, "Public page lookup is unavailable.") from None
    try:
        addresses = result.get(timeout=_remaining(deadline))
    except Empty:
        raise TimeoutError from None
    if isinstance(addresses, OSError) or not addresses:
        raise PublicCaptureError(502, "The public page hostname could not be resolved.")
    return addresses


def _approved_addresses(target: _Target, deadline: float) -> list[_IPAddress]:
    try:
        literal = ipaddress.ip_address(target.hostname)
    except ValueError:
        try:
            addresses = [
                ipaddress.ip_address(value) for value in _lookup(target.hostname, target.port, deadline)
            ]
        except ValueError:
            raise PublicCaptureError(400, "The URL must point to a public network address.") from None
    else:
        addresses = [literal]

    for address in addresses:
        if (
            not address.is_global
            or address.is_reserved
            or address.is_multicast
            or address in IPV4_RELAY_NETWORK
            or (
                isinstance(address, ipaddress.IPv6Address)
                and (
                    address.scope_id is not None
                    or address.is_site_local
                    or address.ipv4_mapped is not None
                    or address.sixtofour is not None
                    or address.teredo is not None
                    or any(address in network for network in IPV6_TRANSLATION_NETWORKS)
                )
            )
        ):
            raise PublicCaptureError(400, "The URL must point to a public network address.")
    return list(dict.fromkeys(addresses))


def _connect(target: _Target, addresses: list[_IPAddress], deadline: float) -> socket.socket:
    for address in addresses:
        ipv6 = address.version == 6
        endpoint = (str(address), target.port, 0, 0) if ipv6 else (str(address), target.port)
        try:
            connection = socket.socket(socket.AF_INET6 if ipv6 else socket.AF_INET, socket.SOCK_STREAM)
        except OSError:
            continue
        try:
            connection.settimeout(min(CONNECT_TIMEOUT_SECONDS, _remaining(deadline)))
            connection.connect(endpoint)
        except OSError:
            connection.close()
            continue
        if not target.secure:
            return connection
        try:
            tls = ssl.create_default_context()
            connection.settimeout(_remaining(deadline))
            return tls.wrap_socket(connection, server_hostname=target.hostname)
        except (OSError, ValueError):
            connection.close()
            raise
    _remaining(deadline)
    raise PublicCaptureError(502, "The public page could not be reached.")


class _ResponseReader(io.RawIOBase):
    def __init__(self, connection: socket.socket, deadline: float, budget: list[int]):
        super().__init__()
        self.connection = connection
        self.deadline = deadline
        self.budget = budget

    def makefile(self, mode: str) -> io.BufferedReader:
        return io.BufferedReader(self)

    def readable(self) -> bool:
        return True

    def readinto(self, buffer: bytearray) -> int:
        self.connection.settimeout(_remaining(self.deadline))
        count = self.connection.recv_into(memoryview(buffer)[: self.budget[0] + 1])
        self.budget[0] -= count
        if self.budget[0] < 0:
            raise PublicCaptureError(413, "The public page exceeds the capture size limit.")
        return count


def _read_content(
    response: http.client.HTTPResponse, mime_types: set[str], mime_error: str
) -> tuple[bytes, str, str]:
    types = response.headers.get_all("Content-Type", [])
    if len(types) != 1:
        raise PublicCaptureError(415, mime_error)
    metadata = Message()
    metadata["Content-Type"] = types[0]
    mime_type = metadata.get_content_type()
    if mime_type not in mime_types or types[0].split(";", 1)[0].strip().lower() != mime_type:
        raise PublicCaptureError(415, mime_error)

    encodings = response.headers.get_all("Content-Encoding", [])
    if encodings and [value.strip().lower() for value in encodings] != ["identity"]:
        raise PublicCaptureError(415, "The public page has an unsupported content encoding.")
    transfers = response.headers.get_all("Transfer-Encoding", [])
    lengths = response.headers.get_all("Content-Length", [])
    if (
        transfers and (lengths or [value.lower() for value in transfers] != ["chunked"])
        or lengths and (len(lengths) != 1 or not re.fullmatch(r"[0-9]+", lengths[0]))
    ):
        raise PublicCaptureError(502, "The public page returned an invalid response.")
    if lengths:
        length = lengths[0].lstrip("0") or "0"
        limit = str(MAX_BODY_BYTES)
        if len(length) > len(limit) or int(length) > MAX_BODY_BYTES:
            raise PublicCaptureError(413, "The public page exceeds the capture size limit.")

    content = response.read(MAX_BODY_BYTES + 1)
    if len(content) > MAX_BODY_BYTES:
        raise PublicCaptureError(413, "The public page exceeds the capture size limit.")
    if response.length not in (0, None):
        raise PublicCaptureError(502, "The public page returned an incomplete response.")
    return content, mime_type, metadata.get_content_charset() or "utf-8"


class _PageText(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.title: list[str] = []
        self.body: list[str] = []
        self.hidden: list[str] = []
        self.in_title = False
        self.in_head = False

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in {"script", "style", "template", "noscript", "svg", "iframe", "object"}:
            self.hidden.append(tag)
        elif not self.hidden:
            if tag == "title":
                self.in_title = True
            elif tag == "head":
                self.in_head = True

    def handle_endtag(self, tag: str) -> None:
        if self.hidden:
            if tag == self.hidden[-1]:
                self.hidden.pop()
        elif tag == "title":
            self.in_title = False
        elif tag == "head":
            self.in_head = False

    def handle_data(self, data: str) -> None:
        if not self.hidden:
            if self.in_title:
                self.title.append(data)
            elif not self.in_head:
                self.body.append(data)


def _line(value: str, limit: int) -> str:
    cleaned = "".join(char if char.isprintable() else " " for char in value)
    return " ".join(cleaned.split())[:limit].rstrip()


def _summarize(content: bytes, mime_type: str, charset: str, hostname: str) -> tuple[str, str | None]:
    encodings = {
        "utf-8": "utf-8-sig",
        "utf-8-sig": "utf-8-sig",
        "us-ascii": "ascii",
        "iso-8859-1": "latin-1",
        "windows-1252": "cp1252",
    }
    encoding = encodings.get(charset, "utf-8-sig")
    if content.startswith((b"\xff\xfe", b"\xfe\xff")):
        encoding = "utf-16"
    if content.startswith((b"\xff\xfe\x00\x00", b"\x00\x00\xfe\xff")):
        encoding = "utf-32"
    text = content.decode(encoding, errors="replace")
    if any(ord(char) < 32 and char not in "\t\n\r\f" for char in text):
        raise PublicCaptureError(415, "The public page did not contain readable text.")
    text = text[:MAX_PREVIEW_INPUT_CHARS]
    if mime_type == "text/html":
        parser = _PageText()
        try:
            parser.feed(text)
            parser.close()
        except (AssertionError, ValueError):
            raise PublicCaptureError(415, "The public page did not contain readable HTML.") from None
        return _line(" ".join(parser.title), MAX_TITLE_LENGTH) or hostname, _line(
            " ".join(parser.body), MAX_PREVIEW_LENGTH
        ) or None
    preview = _line(text, MAX_PREVIEW_LENGTH)
    title = next((_line(line, MAX_TITLE_LENGTH) for line in text.splitlines() if line.strip()), "")
    return title or hostname, preview or None


def _fetch_content(
    url: str, deadline: float, *,
    allowed_https_hosts: frozenset[str] | None = None,
) -> tuple[_Target, bytes, str, str]:
    is_feed = allowed_https_hosts is not None
    mime_types = FEED_MIME_TYPES if is_feed else MIME_TYPES
    mime_error = "The feed must be XML." if is_feed else "The public page must be HTML or plain text."
    accept = ", ".join(sorted(mime_types))
    user_agent = "MediaMind-News/1.0" if is_feed else "MediaMind-Capture/1.0"
    budget = [MAX_TOTAL_WIRE_BYTES]
    try:
        for hop in range(MAX_REDIRECTS + 1):
            target = _parse_target(url)
            if allowed_https_hosts is not None and (
                not target.secure or target.hostname not in allowed_https_hosts
            ):
                raise PublicCaptureError(400, "The feed URL must use HTTPS on an approved host.")
            addresses = _approved_addresses(target, deadline)
            with _connect(target, addresses, deadline) as connection:
                connection.settimeout(_remaining(deadline))
                connection.sendall(
                    (
                        f"GET {target.request_target} HTTP/1.1\r\n"
                        f"Host: {target.authority}\r\n"
                        f"User-Agent: {user_agent}\r\n"
                        f"Accept: {accept}\r\n"
                        "Accept-Encoding: identity\r\n"
                        "Connection: close\r\n\r\n"
                    ).encode("ascii")
                )
                with http.client.HTTPResponse(_ResponseReader(connection, deadline, budget)) as response:
                    response.begin()
                    if response.status in REDIRECT_STATUSES:
                        locations = response.headers.get_all("Location", [])
                        if (
                            hop == MAX_REDIRECTS
                            or len(locations) != 1
                            or not locations[0]
                            or _unsafe_url_characters(locations[0])
                        ):
                            raise PublicCaptureError(502, "The public page returned an invalid redirect.")
                        try:
                            url = urljoin(target.url, locations[0])
                        except ValueError:
                            raise PublicCaptureError(502, "The public page returned an invalid redirect.") from None
                        continue
                    if response.status != 200:
                        raise PublicCaptureError(502, "The public page could not be retrieved.")
                    content, mime_type, charset = _read_content(response, mime_types, mime_error)
            _remaining(deadline)
            return target, content, mime_type, charset
    except TimeoutError:
        raise PublicCaptureError(504, "The public page request timed out.") from None
    except (OSError, http.client.HTTPException, ValueError):
        raise PublicCaptureError(502, "The public page returned an unreadable response.") from None
    raise PublicCaptureError(502, "The public page returned too many redirects.")


def fetch_public_page(url: str) -> FetchedPage:
    deadline = time.monotonic() + TOTAL_TIMEOUT_SECONDS
    target, content, mime_type, charset = _fetch_content(url, deadline)
    try:
        title, preview = _summarize(content, mime_type, charset, target.hostname)
        _remaining(deadline)
    except TimeoutError:
        raise PublicCaptureError(504, "The public page request timed out.") from None
    except (OSError, ValueError):
        raise PublicCaptureError(502, "The public page returned an unreadable response.") from None
    return FetchedPage(target.url, title, content, mime_type, preview)


def fetch_public_xml_feed(url: str, *, allowed_https_hosts: frozenset[str]) -> bytes:
    _, content, _, _ = _fetch_content(
        url, time.monotonic() + TOTAL_TIMEOUT_SECONDS, allowed_https_hosts=allowed_https_hosts
    )
    return content
