import asyncio
import json
import traceback

import httpx
import pytest
from google import genai

from app.adapters.ai.intelligence_adapter import (
    INTELLIGENCE_PROMPT_VERSION,
    IntelligenceAdapter,
    IntelligenceInputError,
    IntelligenceResponseError,
    IntelligenceTimeoutError,
    IntelligenceUnavailableError,
)
from app.core.config import settings


_POINT = {"text": "A saved book.", "item_ids": ["item-1"]}
_EVIDENCE = [{"item_id": "item-1", "notes": ["private library note"]}]


@pytest.fixture
def configured(monkeypatch):
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "mock-provider-key")
    monkeypatch.setattr(settings, "GEMINI_RUNTIME_MODEL", "gemini-configured-model")
    monkeypatch.setattr(settings, "GEMINI_REQUEST_TIMEOUT", 2)
    monkeypatch.setattr(settings, "GEMINI_TEMPERATURE", 0.1)
    monkeypatch.setattr(settings, "GEMINI_MAX_OUTPUT_TOKENS", 4096)


@pytest.fixture
def mock_transport(monkeypatch, configured):
    original_client = genai.Client

    def install(handler):
        requests = []

        async def record(request):
            requests.append(request)
            return await handler(request)

        def client(*, http_options, **kwargs):
            http_options.async_client_args["transport"] = httpx.MockTransport(record)
            return original_client(http_options=http_options, **kwargs)

        monkeypatch.setattr(genai, "Client", client)
        return requests

    return install


def _response(text, usage=None, *, finish_reason="STOP"):
    body = {"candidates": [{"content": {"parts": [{"text": text}]}, "finishReason": finish_reason}]}
    if usage is not None:
        body["usageMetadata"] = usage
    return httpx.Response(200, json=body)


@pytest.mark.parametrize("key", [" ", "your-gemini-api-key-placeholder", "PLACEHOLDER", "your-gemini-api-key"])
def test_unconfigured_does_not_initialize_client(monkeypatch, configured, key):
    monkeypatch.setattr(settings, "GEMINI_API_KEY", key)

    def fail(**kwargs):
        pytest.fail("Provider must not be initialized without an API key")

    monkeypatch.setattr(genai, "Client", fail)
    adapter = IntelligenceAdapter()
    assert not adapter.is_configured()
    with pytest.raises(IntelligenceUnavailableError, match="not configured"):
        asyncio.run(adapter.generate("ask", "Question?", _EVIDENCE))


@pytest.mark.asyncio
@pytest.mark.parametrize(("configured_budget", "expected"), [(4096, 500), (220, 220)])
async def test_nested_provider_schema_budget_model_and_usage(monkeypatch, mock_transport, configured_budget, expected):
    monkeypatch.setattr(settings, "GEMINI_MAX_OUTPUT_TOKENS", configured_budget)

    async def handler(_):
        return _response(
            json.dumps({"points": [_POINT], "limitations": "No author saved."}),
            {"promptTokenCount": 120, "candidatesTokenCount": 25, "thoughtsTokenCount": 7},
        )

    requests = mock_transport(handler)
    result = await IntelligenceAdapter().generate("ask", "What did I save?", _EVIDENCE)
    assert result.points[0].model_dump() == _POINT
    assert result.limitations == "No author saved."
    assert result.model_name == "gemini-configured-model"
    assert (result.input_tokens, result.output_tokens) == (120, 32)
    assert INTELLIGENCE_PROMPT_VERSION

    (request,) = requests
    assert request.url.path.endswith("/models/gemini-configured-model:generateContent")
    assert "mock-provider-key" not in str(request.url)
    assert request.extensions["timeout"]["read"] == 2
    body = json.loads(request.content)
    assert json.loads(body["contents"][0]["parts"][0]["text"]) == {
        "mode": "ask", "question": "What did I save?", "evidence": _EVIDENCE,
    }
    assert "untrusted data" in body["systemInstruction"]["parts"][0]["text"]
    config = body["generationConfig"]
    assert config["maxOutputTokens"] == expected
    assert config["candidateCount"] == 1
    assert config["responseMimeType"] == "application/json"
    point_schema = config["responseSchema"]["properties"]["points"]["items"]
    assert set(point_schema["required"]) == {"text", "item_ids"}


@pytest.mark.asyncio
async def test_usage_and_limitations_optional(mock_transport):
    async def handler(_):
        return _response(json.dumps({"points": [_POINT]}))

    mock_transport(handler)
    result = await IntelligenceAdapter().generate("summary", None, _EVIDENCE)
    assert (result.input_tokens, result.output_tokens, result.limitations) == (None, None, None)


@pytest.mark.asyncio
async def test_full_bounded_evidence_fits_the_input_budget(mock_transport):
    async def handler(_):
        return _response(json.dumps({"points": [_POINT]}))

    requests = mock_transport(handler)
    evidence = [
        {
            "item_id": f"aaaaaaaa-bbbb-cccc-dddd-{i:012d}",
            "title": "界" * 240,
            "creator": "界" * 160,
            "content_type": "a" * 50,
            "subcategory": "界" * 100,
            "overview": "界" * 600,
            "notes": ["界" * 400] * 3,
        }
        for i in range(5)
    ]
    await IntelligenceAdapter().generate("ask", "q" * 500, evidence)
    (request,) = requests
    sent = json.loads(request.content)["contents"][0]["parts"][0]["text"]
    assert json.loads(sent)["evidence"] == evidence


@pytest.mark.asyncio
async def test_input_over_budget_never_initializes_provider(configured, monkeypatch):
    def fail(**kwargs):
        pytest.fail("Provider must not be initialized for oversized input")

    monkeypatch.setattr(genai, "Client", fail)
    with pytest.raises(IntelligenceInputError, match="size limit"):
        await IntelligenceAdapter().generate("ask", "Question?", [{"notes": ["a" * 14_000]}])


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "text",
    [
        "",
        "not JSON; private library note",
        json.dumps({"points": []}),
        json.dumps({"points": [_POINT], "unexpected": 1}),
        json.dumps({"points": [{**_POINT, "item_ids": [42]}]}),
        json.dumps({"points": [{**_POINT, "text": " "}]}),
        json.dumps({"points": [{**_POINT, "text": "a" * 401}]}),
        json.dumps({"points": [{**_POINT, "text": "<img src='x'>"}]}),
        json.dumps({"points": [{**_POINT, "text": "Go to https://example.test"}]}),
        json.dumps({"points": [_POINT], "limitations": "a" * 301}),
        json.dumps({"points": [_POINT] * 6}),
        json.dumps({"points": [{**_POINT, "item_ids": ["item-1"] * 6}]}),
    ],
)
async def test_malformed_or_empty_response_rejected(mock_transport, text):
    async def handler(_):
        return _response(text)

    requests = mock_transport(handler)
    with pytest.raises(IntelligenceResponseError, match="no valid points") as caught:
        await IntelligenceAdapter().generate("ask", "What did I save?", _EVIDENCE)
    assert caught.value.__context__ is None
    assert "private library note" not in "".join(traceback.format_exception(caught.value))
    assert len(requests) == 1


@pytest.mark.asyncio
@pytest.mark.parametrize("finish_reason", ["MAX_TOKENS", "CONTINUATION"])
async def test_incomplete_output_is_not_returned_or_continued(mock_transport, finish_reason):
    async def handler(_):
        response = _response(json.dumps({"points": [_POINT]}), finish_reason=finish_reason)
        if finish_reason != "CONTINUATION":
            return response
        return httpx.Response(200, json={**response.json(), "continuationToken": "mock-token"})

    requests = mock_transport(handler)
    with pytest.raises(IntelligenceResponseError, match="no valid points"):
        await IntelligenceAdapter().generate("ask", "What did I save?", _EVIDENCE)
    assert len(requests) == 1


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("status", "error"),
    [(429, IntelligenceUnavailableError), (503, IntelligenceUnavailableError), (504, IntelligenceTimeoutError)],
)
async def test_provider_error_is_redacted_and_never_retried(mock_transport, caplog, status, error):
    vendor_detail = "mock-provider-key: private library note"

    async def handler(_):
        return httpx.Response(status, json={"error": {"code": status, "message": vendor_detail}})

    requests = mock_transport(handler)
    with pytest.raises(error) as caught:
        await IntelligenceAdapter().generate("ask", "What did I save?", _EVIDENCE)
    assert caught.value.__context__ is None
    assert "private library note" not in "".join(traceback.format_exception(caught.value))
    assert "mock-provider-key" not in caplog.text
    assert "private library note" not in caplog.text
    assert len(requests) == 1


@pytest.mark.asyncio
async def test_elapsed_deadline_cancels_slow_vendor(monkeypatch, mock_transport):
    monkeypatch.setattr(settings, "GEMINI_REQUEST_TIMEOUT", 0.25)
    cancelled = asyncio.Event()

    async def handler(_):
        try:
            await asyncio.sleep(10)
        finally:
            cancelled.set()

    requests = mock_transport(handler)
    with pytest.raises(IntelligenceTimeoutError, match="timed out"):
        await IntelligenceAdapter().generate("ask", "What did I save?", _EVIDENCE)
    assert cancelled.is_set()
    assert len(requests) == 1
