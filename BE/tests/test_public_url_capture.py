import io
import socket
import ssl
from threading import Event

import pytest

from app.services import public_url_capture as capture


def _response(
    body: bytes = b"",
    status: int = 200,
    headers: tuple[tuple[str, str], ...] = (),
) -> bytes:
    return (
        f"HTTP/1.1 {status} Test\r\n"
        + "".join(f"{name}: {value}\r\n" for name, value in headers)
        + "\r\n"
    ).encode("ascii") + body


class _Socket:
    def __init__(self, wire: bytes, family: int):
        self.family = family
        self.data = io.BytesIO(wire)
        self.endpoint: tuple | None = None
        self.request = b""
        self.closed = False

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()

    def close(self):
        self.closed = True

    def settimeout(self, seconds):
        assert seconds > 0

    def connect(self, endpoint):
        self.endpoint = endpoint

    def sendall(self, data):
        self.request = data

    def recv_into(self, buffer):
        return self.data.readinto(buffer)


@pytest.fixture
def network(monkeypatch):
    wires: list[bytes] = []
    connections: list[_Socket] = []
    lookups: list[tuple[str, int]] = []
    answers = {"first.example.": ["1.1.1.1"], "next.example.": ["2606:4700::1111"]}
    tls_names: list[str] = []
    verified_context = ssl.create_default_context()

    def socket_factory(family, kind):
        assert kind == socket.SOCK_STREAM
        connection = _Socket(wires.pop(0), family)
        connections.append(connection)
        return connection

    def resolve(host, port, *, type, proto):
        assert type == socket.SOCK_STREAM
        assert proto == socket.IPPROTO_TCP
        lookups.append((host, port))
        return [(None, None, None, None, (address, port)) for address in answers[host]]

    class TLSContext:
        def wrap_socket(self, connection, *, server_hostname):
            assert verified_context.check_hostname
            assert verified_context.verify_mode == ssl.CERT_REQUIRED
            assert connection.endpoint is not None
            tls_names.append(server_hostname)
            return connection

    monkeypatch.setattr(capture.socket, "getaddrinfo", resolve)
    monkeypatch.setattr(capture.socket, "socket", socket_factory)
    monkeypatch.setattr(capture.ssl, "create_default_context", TLSContext)
    return wires, connections, lookups, answers, tls_names


def test_redirect_pins_each_ip_preserves_tls_name_and_does_not_forward_headers(network):
    wires, connections, lookups, _, tls_names = network
    body = (
        b"<head><title>   A &amp; B </title><style>hidden</style></head>"
        b"<body>Readable <b>page.</b><script>alert(1)</script><template>secret</template></body>"
    )
    wires.extend([
        _response(status=302, headers=(
            ("Location", "https://next.example:443/page?q=1#fragment"),
            ("Set-Cookie", "upstream=private"),
        )),
        _response(body, headers=(("Content-Type", "Text/HTML; charset=UTF-8"),)),
    ])
    result = capture.fetch_public_page("https://First.example/source?token=private")

    assert result == capture.FetchedPage("https://next.example/page?q=1", "A & B", body, "text/html", "Readable page.")
    assert lookups == [("first.example.", 443), ("next.example.", 443)]
    assert tls_names == ["first.example", "next.example"]
    assert connections[0].endpoint == ("1.1.1.1", 443)
    assert connections[1].family == socket.AF_INET6
    assert connections[1].endpoint == ("2606:4700::1111", 443, 0, 0)
    assert b"GET /page?q=1 HTTP/1.1\r\nHost: next.example\r\n" in connections[1].request
    assert b"Accept-Encoding: identity" in connections[1].request
    assert all(value not in connections[1].request for value in (b"Cookie:", b"Authorization:", b"token=private"))
    assert all(connection.closed for connection in connections)


def test_relative_redirect_resolves_again_before_connecting(network, monkeypatch):
    wires, connections, _, _, _ = network
    answers = iter([["1.1.1.1"], ["127.0.0.1"]])
    monkeypatch.setattr(capture, "_lookup", lambda *args: next(answers))
    wires.append(_response(status=302, headers=(("Location", "/later"),)))
    with pytest.raises(capture.PublicCaptureError) as exc:
        capture.fetch_public_page("http://first.example/start")
    assert exc.value.status_code == 400
    assert len(connections) == 1


@pytest.mark.parametrize("url", [
    "file:///private",
    "https://alice:secret@first.example/",
    "http://first.example:443/",
    "https://first.example:8443/",
    "https://first.example:/",
    "https://first.example\\@next.example/",
    "https://first.example/\r\nInjected:x",
    "https://[2606:4700::1111]extra/",
    "http://127.0.0.1/",
    "http://10.0.0.1/",
    "http://169.254.169.254/",
    "http://100.64.0.1/",
    "http://192.0.2.1/",
    "http://224.0.0.1/",
    "http://[::1]/",
    "http://[::ffff:127.0.0.1]/",
    "http://[64:ff9b::a00:1]/",
    "http://[2002:7f00:1::]/",
])
def test_rejects_unsafe_urls_before_network_access(network, url):
    _, connections, lookups, _, _ = network
    with pytest.raises(capture.PublicCaptureError) as exc:
        capture.fetch_public_page(url)
    assert exc.value.status_code == 400
    assert "secret" not in str(exc.value)
    assert not lookups
    assert not connections


def test_rejects_mixed_public_and_private_dns_answers(network):
    _, connections, _, answers, _ = network
    answers["first.example."] = ["1.1.1.1", "fd00::1"]
    with pytest.raises(capture.PublicCaptureError) as exc:
        capture.fetch_public_page("http://first.example/")
    assert exc.value.status_code == 400
    assert not connections


def test_redirect_limit(network, monkeypatch):
    wires, connections, _, _, _ = network
    monkeypatch.setattr(capture, "MAX_REDIRECTS", 1)
    wires.extend([_response(status=302, headers=(("Location", "/loop"),))] * 2)
    with pytest.raises(capture.PublicCaptureError) as exc:
        capture.fetch_public_page("http://first.example/")
    assert exc.value.status_code == 502
    assert len(connections) == 2


def test_cumulative_response_limit_covers_redirects(network, monkeypatch):
    wires, connections, _, _, _ = network
    first = _response(status=302, headers=(("Location", "/later"),))
    final = _response(b"Text", headers=(("Content-Type", "text/plain"),))
    monkeypatch.setattr(capture, "MAX_TOTAL_WIRE_BYTES", len(first) + len(final) - 1)
    wires.extend([first, final])
    with pytest.raises(capture.PublicCaptureError) as exc:
        capture.fetch_public_page("http://first.example/")
    assert exc.value.status_code == 413
    assert all(connection.closed for connection in connections)


@pytest.mark.parametrize(("wire", "status"), [
    (_response(status=404), 502),
    (_response(b"abc"), 415),
    (_response(b"abc", headers=(("Content-Type", "image/png"),)), 415),
    (_response(b"\x00\x01", headers=(("Content-Type", "text/plain"),)), 415),
    (_response(b"abc", headers=(("Content-Type", "text/plain"), ("Content-Encoding", "gzip"))), 415),
    (_response(b"abc", headers=(("Content-Type", "text/plain"), ("Content-Length", "4"))), 502),
    (_response(b"abc", headers=(("Content-Type", "text/plain"), ("Content-Length", "100"))), 413),
    (_response(b"123456789", headers=(("Content-Type", "text/plain"),)), 413),
    (_response(b"9\r\n123456789\r\n0\r\n\r\n", headers=(
        ("Content-Type", "text/plain"), ("Transfer-Encoding", "chunked"),
    )), 413),
])
def test_response_limits_and_safe_errors(network, monkeypatch, wire, status):
    wires, connections, _, _, _ = network
    wires.append(wire)
    monkeypatch.setattr(capture, "MAX_BODY_BYTES", 8)
    with pytest.raises(capture.PublicCaptureError) as exc:
        capture.fetch_public_page("http://first.example/?secret=x")
    assert exc.value.status_code == status
    assert "secret" not in str(exc.value)
    assert connections[0].closed


def test_plain_text_keeps_original_content_with_bounded_readable_summary(network):
    wires, _, _, _, _ = network
    body = b"\r\n Caf\xe9 & tea\r\n" + b" a" * 1000
    wires.append(_response(body, headers=(("Content-Type", "text/plain; charset=windows-1252"),)))
    page = capture.fetch_public_page("http://first.example/")
    assert page.content == body
    assert page.mime_type == "text/plain"
    assert page.title == "Café & tea"
    assert page.preview is not None
    assert page.preview.startswith("Café & tea a")
    assert len(page.preview) <= capture.MAX_PREVIEW_LENGTH


def test_total_deadline_bounds_blocked_dns(network, monkeypatch):
    released = Event()

    def blocked_resolver(*args, **kwargs):
        released.wait(2)
        raise socket.gaierror("private resolver error")

    monkeypatch.setattr(capture.socket, "getaddrinfo", blocked_resolver)
    monkeypatch.setattr(capture, "TOTAL_TIMEOUT_SECONDS", 0.05)
    try:
        with pytest.raises(capture.PublicCaptureError) as exc:
            capture.fetch_public_page("http://first.example/")
        assert exc.value.status_code == 504
        assert "private resolver error" not in str(exc.value)
    finally:
        released.set()


def test_http_reads_apply_absolute_deadline_even_with_incremental_data(network, monkeypatch):
    wires, _, _, _, _ = network
    wires.append(_response(b"abc", headers=(("Content-Type", "text/plain"),)))
    now = 0.0
    monkeypatch.setattr(capture.time, "monotonic", lambda: now)
    monkeypatch.setattr(capture, "TOTAL_TIMEOUT_SECONDS", 0.25)
    original_read = _Socket.recv_into

    def slow_read(self, buffer):
        nonlocal now
        now += 0.1
        return original_read(self, buffer[:1])

    monkeypatch.setattr(_Socket, "recv_into", slow_read)
    with pytest.raises(capture.PublicCaptureError) as exc:
        capture.fetch_public_page("http://1.1.1.1/")
    assert exc.value.status_code == 504


def test_feed_transport_pins_each_approved_https_hop(network):
    wires, connections, lookups, _, tls_names = network
    body = b'<rss version="2.0"><channel/></rss>'
    wires.extend([
        _response(status=301, headers=(("Location", "https://next.example/current"),)),
        _response(body, headers=(("Content-Type", "application/rss+xml; charset=utf-8"),)),
    ])

    assert capture.fetch_public_xml_feed(
        "https://first.example/feed", allowed_https_hosts=frozenset({"first.example", "next.example"})
    ) == body
    assert lookups == [("first.example.", 443), ("next.example.", 443)]
    assert tls_names == ["first.example", "next.example"]
    assert connections[0].endpoint == ("1.1.1.1", 443)
    assert connections[1].endpoint == ("2606:4700::1111", 443, 0, 0)
    assert b"Accept: application/rss+xml, application/xml, text/xml\r\n" in connections[1].request
    assert b"Accept-Encoding: identity\r\n" in connections[1].request


@pytest.mark.parametrize("destination", [
    "http://first.example/feed",
    "https://next.example/feed",
    "https://first.example.next.example/feed",
    "https://first.example:8443/feed",
])
def test_feed_transport_blocks_unapproved_redirects_before_dns(network, destination):
    wires, connections, lookups, _, _ = network
    wires.append(_response(status=302, headers=(("Location", destination),)))
    with pytest.raises(capture.PublicCaptureError):
        capture.fetch_public_xml_feed(
            "https://first.example/feed", allowed_https_hosts=frozenset({"first.example"})
        )
    assert lookups == [("first.example.", 443)]
    assert len(connections) == 1


@pytest.mark.parametrize(("headers", "status"), [
    ((("Content-Type", "text/html"),), 415),
    ((("Content-Type", "application/rss+xml"), ("Content-Encoding", "gzip")), 415),
    ((("Content-Type", "application/rss+xml"), ("Content-Length", "9")), 413),
    ((("Content-Type", "application/rss+xml"),), 413),
])
def test_feed_transport_enforces_xml_type_identity_encoding_and_body_limit(network, monkeypatch, headers, status):
    wires, _, _, _, _ = network
    wires.append(_response(b"123456789", headers=headers))
    monkeypatch.setattr(capture, "MAX_BODY_BYTES", 8)
    with pytest.raises(capture.PublicCaptureError) as exc:
        capture.fetch_public_xml_feed(
            "https://first.example/feed", allowed_https_hosts=frozenset({"first.example"})
        )
    assert exc.value.status_code == status


def test_feed_transport_rejects_nonpublic_resolution_on_approved_host(network):
    _, connections, _, answers, _ = network
    answers["first.example."] = ["1.1.1.1", "127.0.0.1"]
    with pytest.raises(capture.PublicCaptureError) as exc:
        capture.fetch_public_xml_feed(
            "https://first.example/feed", allowed_https_hosts=frozenset({"first.example"})
        )
    assert exc.value.status_code == 400
    assert not connections
