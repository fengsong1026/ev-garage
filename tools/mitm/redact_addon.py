"""mitmproxy addon: record sanitised request/response metadata only.

What it records
---------------
* method, host, sanitised path (numeric / UUID-like segments -> "{id}")
* query parameter NAMES (values are never read)
* request/response header NAMES (sensitive headers dropped, values never read)
* status code, content type, body size
* JSON *structure*: key names and value types. Scalar values are NEVER written.

What it never records
---------------------
Cookies, tokens, Authorization values, request/response bodies, precise
coordinates, or any scalar value. Output is JSONL, mode 0600, intended to stay
local. Do not commit it (tools/mitm/output/ is git-ignored).

Usage
-----
    mitmweb --listen-port 43188 --web-port 43181 --scripts tools/mitm/redact_addon.py

Environment variables
---------------------
MITM_REDACT_OUTPUT   output JSONL path (default: tools/mitm/output/capture.jsonl)
MITM_HOST_FILTER     optional regex; only matching request hosts are recorded
MITM_PATH_FILTER     optional regex; only matching request paths are recorded
"""

from __future__ import annotations

import json
import os
import re
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit

from mitmproxy import ctx, http

SCHEMA = "mitm-redact/v1"
DEFAULT_OUTPUT = "tools/mitm/output/capture.jsonl"
MAX_BODY_BYTES = 512 * 1024
MAX_DEPTH = 6
MAX_KEYS = 200
MAX_LIST_SAMPLE = 1

SENSITIVE_NAME = re.compile(
    r"(auth|cookie|token|secret|session|signature|password|passwd|credential|"
    r"api[-_]?key|phone|mobile|vin|latitude|longitude|^lat$|^lon$|^lng$|gps|"
    r"location|address)",
    re.IGNORECASE,
)
ID_SEGMENT = re.compile(
    r"(?:^[0-9]{4,}$|^[0-9a-fA-F]{8,}$|^[0-9a-fA-F-]{32,}$|^[A-Za-z0-9_-]{24,}$)"
)
DROPPED_HEADERS = re.compile(
    r"(auth|cookie|token|secret|session|signature|api[-_]?key)", re.IGNORECASE
)


def _output_path() -> Path:
    return Path(os.environ.get("MITM_REDACT_OUTPUT", DEFAULT_OUTPUT)).expanduser()


def _compile_filter(name: str) -> re.Pattern[str] | None:
    value = os.environ.get(name, "").strip()
    if not value:
        return None
    try:
        return re.compile(value, re.IGNORECASE)
    except re.error:
        ctx.log.warn(f"Ignoring invalid regex in {name}")
        return None


HOST_FILTER = _compile_filter("MITM_HOST_FILTER")
PATH_FILTER = _compile_filter("MITM_PATH_FILTER")


def _sanitize_path(path: str) -> str:
    parts = [
        "{id}" if ID_SEGMENT.fullmatch(segment) else segment
        for segment in path.split("/")
    ]
    return "/".join(parts)[:300]


def _safe_key(key: str) -> str:
    """Keep field names, but hide dynamic IDs used as object keys."""
    if ID_SEGMENT.fullmatch(key):
        return "{id}"
    return key[:80]


def _describe(value: object, depth: int = 0) -> object:
    """Return the shape of a JSON value without any scalar values."""
    if depth > MAX_DEPTH:
        return {"__truncated": "max_depth"}

    if isinstance(value, dict):
        described: dict[str, object] = {}
        for index, (key, child) in enumerate(value.items()):
            if index >= MAX_KEYS:
                described["__truncated"] = f"{len(value) - MAX_KEYS} more keys"
                break
            described[_safe_key(str(key))] = _describe(child, depth + 1)
        return described

    if isinstance(value, list):
        return {
            "__type": "array",
            "length": len(value),
            "item": _describe(value[0], depth + 1) if value else None,
        }

    if value is None:
        return "null"
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, (int, float)):
        return "number"
    if isinstance(value, str):
        return "string"
    return "unknown"


def _json_shape(raw: bytes | None, text_getter) -> dict[str, object] | None:
    """Parse a JSON body and return only its shape; never its values."""
    if not raw or len(raw) > MAX_BODY_BYTES:
        return None
    try:
        text = text_getter()
        if not text:
            return None
        return {"json": _describe(json.loads(text))}
    except (ValueError, TypeError, UnicodeDecodeError):
        return {"json_parse_error": True}


def _header_names(headers) -> list[str]:
    names = {
        name
        for name in headers.keys()
        if not DROPPED_HEADERS.search(name)
    }
    return sorted(names)[:50]


def _query_keys(query) -> list[str]:
    keys = {key for key in query.keys() if not SENSITIVE_NAME.search(key)}
    return sorted(keys)[:50]


def _content_type(headers) -> str:
    return (headers.get("content-type") or "").split(";")[0].strip().lower()[:120]


def _is_json(content_type: str) -> bool:
    return "json" in content_type


def _record(flow: http.HTTPFlow) -> None:
    request = flow.request
    response = flow.response
    if response is None:
        return

    url = urlsplit(request.url)
    request_type = _content_type(request.headers)
    response_type = _content_type(response.headers)

    record = {
        "schema": SCHEMA,
        "captured_at": datetime.now(timezone.utc).isoformat(),
        "flow_id": flow.id,
        "request": {
            "method": request.method,
            "host": request.host[:200],
            "path": _sanitize_path(url.path or request.path),
            "query_keys": _query_keys(request.query),
            "header_names": _header_names(request.headers),
            "content_type": request_type,
        },
        "response": {
            "status": response.status_code,
            "content_type": response_type,
            "body_bytes": len(response.raw_content or b""),
        },
    }

    if _is_json(request_type):
        shape = _json_shape(
            request.raw_content, lambda: request.get_text(strict=False)
        )
        if shape is not None:
            record["request"].update(shape)  # type: ignore[union-attr]

    if _is_json(response_type):
        shape = _json_shape(
            response.raw_content, lambda: response.get_text(strict=False)
        )
        if shape is not None:
            record["response"].update(shape)  # type: ignore[union-attr]

    _append(record)


def _append(record: dict[str, object]) -> None:
    path = _output_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    line = json.dumps(record, ensure_ascii=False, separators=(",", ":"))
    with path.open("a", encoding="utf-8") as handle:
        handle.write(line + "\n")
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass


class SanitisingRecorder:
    def response(self, flow: http.HTTPFlow) -> None:
        request = flow.request
        if HOST_FILTER is not None and not HOST_FILTER.search(request.host):
            return
        path = urlsplit(request.url).path
        if PATH_FILTER is not None and not PATH_FILTER.search(path):
            return
        try:
            _record(flow)
        except Exception as error:  # never log request data in the error path
            ctx.log.warn(f"redact_addon: failed to record flow ({type(error).__name__})")


addons = [SanitisingRecorder()]