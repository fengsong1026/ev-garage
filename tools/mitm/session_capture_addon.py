"""Opt-in local session capture for bootstrapping the read-only exporter.

WARNING: This addon writes real credentials (the App session cookie) to a local
file. It is NOT part of the default capture flow.

  * Output defaults to tools/mitm/output/session.json, mode 0600.
  * tools/mitm/output/ is git-ignored.
  * Delete the file after the export, or move it to an encrypted store.
  * Never paste this file, its cookie, or its vid into chat, issues or logs.

What it captures (only host mobile.iccc.xiaomiev.com):
  - origin, cookie, non-cookie request headers
  - vid (vehicle identifier), car model
  - schema garage-session/v2
  - per-domain samples under domains.trip and domains.charge
  - trip/list samples: beginDate, direction, returned day range
  - charging-list pagination samples for the confirmed charge list path

What it deliberately does NOT capture:
  - response bodies, coordinates, trip IDs, charge IDs, VIN, plate, user identifiers
  - charging energy, money, station addresses, or order numbers

Usage:
    mitmweb --listen-port 43188 --web-port 43181 \
      --scripts tools/mitm/redact_addon.py \
      --scripts tools/mitm/session_capture_addon.py

Environment:
    MITM_SESSION_OUTPUT   output path (default: tools/mitm/output/session.json)
"""

from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit

from mitmproxy import ctx, http

TARGET_HOST = "mobile.iccc.xiaomiev.com"
DEFAULT_OUTPUT = "tools/mitm/output/session.json"
MAX_LIST_SAMPLES = 40
MAX_MONTH_SAMPLES = 24
MAX_CHARGE_SAMPLES = 40

TRIP_LIST_PATH = "/mobile/trip/list"
MONTH_STATS_PATH = "/mobile/trip/queryMonthStats"
MONTHS_PATH = "/mobile/trip/queryTripMonths"
CAR_LIST_PATH = "/mobile/clientbusiness/IcccUserAuthService/getUserCarListV3"

CHARGE_LIST_PATH = "/mobile/data-stats/charging/chargeList"
CHARGE_MONTHS_PATH = "/mobile/data-stats/charging/queryMonths"
CHARGE_MONTH_STATS_PATH = "/mobile/data-stats/charging/queryMonthStats"

# Confirmed from the 2026-11-30 redacted capture. Samples keep the month
# cursor, direction, returned month span, and record count only.
CHARGE_LIST_ENDPOINTS: list[dict] = [
    {
        "path": CHARGE_LIST_PATH,
        "cursor_field": "beginMonth",
        "cursor_kind": "month",
        "direction_field": "direction",
        "grouped_by_month": True,
    }
]

DROPPED_HEADERS = {"host", "content-length", "proxy-connection", "connection"}


def _output_path() -> Path:
    return Path(os.environ.get("MITM_SESSION_OUTPUT", DEFAULT_OUTPUT)).expanduser()


def _read() -> dict:
    path = _output_path()
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
        return value if isinstance(value, dict) else {}
    except (OSError, ValueError):
        return {}


def _write(data: dict) -> None:
    path = _output_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    os.chmod(tmp, 0o600)
    tmp.replace(path)
    os.chmod(path, 0o600)


def _json_body(flow: http.HTTPFlow) -> dict | None:
    try:
        text = flow.request.get_text(strict=False)
        value = json.loads(text) if text else None
        return value if isinstance(value, dict) else None
    except (ValueError, TypeError, UnicodeDecodeError):
        return None


def _json_response(flow: http.HTTPFlow) -> dict | None:
    if flow.response is None:
        return None
    try:
        text = flow.response.get_text(strict=False)
        value = json.loads(text) if text else None
        return value if isinstance(value, dict) else None
    except (ValueError, TypeError, UnicodeDecodeError):
        return None


def _request_path(flow: http.HTTPFlow) -> str:
    return urlsplit(flow.request.url).path


def _cookie_header(flow: http.HTTPFlow) -> str:
    """HTTP/2 may split cookies across multiple header fields."""
    values = flow.request.headers.get_all("cookie") or []
    return "; ".join(value for value in values if value)


def _parse_cookie_header(value: str) -> dict[str, str]:
    jar: dict[str, str] = {}
    for part in value.split(";"):
        name, separator, cookie_value = part.strip().partition("=")
        if separator and name:
            jar[name] = cookie_value
    return jar


def _merge_set_cookies(data: dict, flow: http.HTTPFlow) -> None:
    """Track rotated cookies without recording their values in logs."""
    set_cookies = flow.response.headers.get_all("set-cookie") or []
    if not set_cookies:
        return

    jar = data.get("cookie_jar")
    if not isinstance(jar, dict):
        jar = {}
    meta = data.setdefault("set_cookie_meta", [])

    for raw in set_cookies:
        parts = raw.split(";")
        name, separator, cookie_value = parts[0].strip().partition("=")
        if not separator or not name:
            continue

        attributes: dict[str, str] = {}
        for attribute in parts[1:]:
            key, _, attribute_value = attribute.strip().partition("=")
            attributes[key.lower()] = attribute_value.strip()

        if attributes.get("max-age") == "0":
            jar.pop(name, None)
        else:
            jar[name] = cookie_value

        meta.append(
            {
                "name": name,
                "max_age": attributes.get("max-age"),
                "expires": attributes.get("expires"),
                "domain": attributes.get("domain"),
                "path": attributes.get("path"),
                "http_only": "httponly" in attributes,
                "secure": "secure" in attributes,
            }
        )
        del meta[:-100]

    if jar:
        data["cookie_jar"] = jar
        data["cookie"] = "; ".join(f"{key}={value}" for key, value in jar.items())


def _charge_list_endpoint(path: str) -> dict | None:
    for endpoint in CHARGE_LIST_ENDPOINTS:
        if endpoint.get("path") == path:
            return endpoint
    return None


def _is_cursor_value(value: object) -> bool:
    return isinstance(value, str) or (isinstance(value, int) and not isinstance(value, bool))


def _charge_list_sample(endpoint: dict, body: dict, payload: dict | None) -> dict | None:
    """Keep the page cursor and, when configured, a count and date span.

    Does not copy record identifiers, energy, money, coordinates, or addresses.
    """
    cursor_field = endpoint.get("cursor_field")
    cursor_kind = endpoint.get("cursor_kind")
    cursor_value = body.get(cursor_field) if isinstance(cursor_field, str) else None
    if not isinstance(cursor_kind, str) or not _is_cursor_value(cursor_value):
        return None

    sample: dict = {
        "path": endpoint.get("path"),
        "cursor_kind": cursor_kind,
        "cursor": str(cursor_value),
    }
    direction_field = endpoint.get("direction_field")
    if isinstance(direction_field, str):
        direction = body.get(direction_field)
        if isinstance(direction, int) and not isinstance(direction, bool):
            sample["direction"] = direction

    data_node = payload.get("data") if isinstance(payload, dict) else None
    if endpoint.get("grouped_by_month") and isinstance(data_node, list):
        months = sorted(
            item.get("month")
            for item in data_node
            if isinstance(item, dict) and isinstance(item.get("month"), str)
        )
        record_count = sum(
            len(item.get("list"))
            for item in data_node
            if isinstance(item, dict) and isinstance(item.get("list"), list)
        )
        sample["record_count"] = record_count
        sample["first_date"] = months[0] if months else None
        sample["last_date"] = months[-1] if months else None
        return sample

    records_field = endpoint.get("records_field")
    records = data_node.get(records_field) if isinstance(records_field, str) and isinstance(data_node, dict) else None
    if isinstance(records, list):
        sample["record_count"] = len(records)
        date_field = endpoint.get("date_field")
        if isinstance(date_field, str):
            dates = sorted(
                item.get(date_field)
                for item in records
                if isinstance(item, dict) and isinstance(item.get(date_field), str)
            )
            sample["first_date"] = dates[0] if dates else None
            sample["last_date"] = dates[-1] if dates else None
    return sample


def _domains(data: dict) -> dict:
    domains = data.get("domains")
    if not isinstance(domains, dict):
        domains = {}
        data["domains"] = domains
    for name in ("trip", "charge"):
        if not isinstance(domains.get(name), dict):
            domains[name] = {}
    return domains


def _upsert_sample(samples: list[dict], sample: dict, key_fields: tuple[str, ...], limit: int) -> None:
    for index, existing in enumerate(samples):
        if all(existing.get(key) == sample.get(key) for key in key_fields):
            samples[index] = sample
            return
    samples.append(sample)
    del samples[:-limit]


class SessionCapture:
    def running(self) -> None:
        ctx.log.warn(
            "session_capture: writing credentials to "
            f"{_output_path()} (mode 0600). Delete it after the export."
        )

    def request(self, flow: http.HTTPFlow) -> None:
        if flow.request.host != TARGET_HOST:
            return

        try:
            body = _json_body(flow)
            flow.metadata["session_body"] = body
            path = _request_path(flow)
            data = _read()

            data["schema"] = "garage-session/v2"
            domains = _domains(data)
            data["origin"] = f"{flow.request.scheme}://{flow.request.host}"
            data["captured_at"] = datetime.now(timezone.utc).isoformat()

            cookie = _cookie_header(flow)
            if cookie:
                data["cookie"] = cookie
                jar = data.get("cookie_jar")
                if not isinstance(jar, dict):
                    jar = {}
                jar.update(_parse_cookie_header(cookie))
                data["cookie_jar"] = jar

            headers = {
                name: value
                for name, value in flow.request.headers.items()
                if name.lower() not in DROPPED_HEADERS and name.lower() != "cookie"
            }
            if headers:
                data["headers"] = headers
                data.setdefault("request_headers", {})[path] = headers
            data.setdefault("http_versions", {})[path] = getattr(flow.request, "http_version", None)

            if body:
                vid = body.get("vid")
                if isinstance(vid, str) and vid:
                    data["vid"] = vid

            if path == TRIP_LIST_PATH and body:
                begin_date = body.get("beginDate")
                direction = body.get("direction")
                if isinstance(begin_date, str) and isinstance(direction, int):
                    sample = {"begin_date": begin_date, "direction": direction}
                    _upsert_sample(
                        domains["trip"].setdefault("list_samples", []),
                        sample,
                        ("begin_date", "direction"),
                        MAX_LIST_SAMPLES,
                    )

            if path == CHARGE_MONTH_STATS_PATH and body:
                month = body.get("month")
                if isinstance(month, str):
                    _upsert_sample(
                        domains["charge"].setdefault("month_stat_samples", []),
                        {"month": month},
                        ("month",),
                        MAX_MONTH_SAMPLES,
                    )

            if path == MONTH_STATS_PATH and body:
                month = body.get("month")
                if isinstance(month, str):
                    _upsert_sample(
                        domains["trip"].setdefault("month_stat_samples", []),
                        {"month": month},
                        ("month",),
                        MAX_MONTH_SAMPLES,
                    )

            endpoint = _charge_list_endpoint(path)
            if endpoint and body:
                sample = _charge_list_sample(endpoint, body, None)
                if sample:
                    _upsert_sample(
                        domains["charge"].setdefault("list_samples", []),
                        sample,
                        ("path", "cursor"),
                        MAX_CHARGE_SAMPLES,
                    )

            _write(data)
        except Exception as error:  # never log request values
            ctx.log.warn(f"session_capture: request capture failed ({type(error).__name__})")

    def response(self, flow: http.HTTPFlow) -> None:
        if flow.request.host != TARGET_HOST:
            return

        try:
            path = _request_path(flow)
            payload = _json_response(flow)
            data = _read()
            domains = _domains(data)
            data["last_status"] = flow.response.status_code
            _merge_set_cookies(data, flow)

            if not payload:
                data["captured_at"] = datetime.now(timezone.utc).isoformat()
                _write(data)
                return

            if path == CAR_LIST_PATH:
                car_data = payload.get("data")
                if isinstance(car_data, dict):
                    own = car_data.get("ownCarList")
                    if isinstance(own, list) and own and isinstance(own[0], dict):
                        car = own[0]
                        vid = car.get("vid")
                        model = car.get("carModel")
                        if isinstance(vid, str) and vid:
                            data["vid"] = vid
                        if isinstance(model, str):
                            data["car_model"] = model

            if path == CHARGE_MONTHS_PATH:
                month_data = payload.get("data")
                if isinstance(month_data, dict):
                    bounds = {
                        key: month_data.get(key)
                        for key in ("beginYear", "endYear", "beginMonth", "endMonth")
                        if isinstance(month_data.get(key), str)
                    }
                    if bounds:
                        domains["charge"]["month_bounds"] = bounds

            if path == MONTHS_PATH:
                month_data = payload.get("data")
                if isinstance(month_data, dict):
                    listing = month_data.get("list")
                    if isinstance(listing, list):
                        domains["trip"]["available_months"] = listing

            endpoint = _charge_list_endpoint(path)
            if endpoint:
                body = flow.metadata.get("session_body") or {}
                if isinstance(body, dict):
                    sample = _charge_list_sample(endpoint, body, payload)
                    if sample:
                        _upsert_sample(
                            domains["charge"].setdefault("list_samples", []),
                            sample,
                            ("path", "cursor"),
                            MAX_CHARGE_SAMPLES,
                        )

            if path == TRIP_LIST_PATH:
                body = flow.metadata.get("session_body") or {}
                days = payload.get("data")
                if isinstance(days, list):
                    day_strs = sorted(
                        day.get("dayStr")
                        for day in days
                        if isinstance(day, dict) and isinstance(day.get("dayStr"), str)
                    )
                    trip_count = sum(
                        len(day.get("carTripList") or [])
                        for day in days
                        if isinstance(day, dict)
                    )
                    sample = {
                        "begin_date": body.get("beginDate"),
                        "direction": body.get("direction"),
                        "first_day": day_strs[0] if day_strs else None,
                        "last_day": day_strs[-1] if day_strs else None,
                        "day_count": len(day_strs),
                        "trip_count": trip_count,
                    }
                    _upsert_sample(
                        domains["trip"].setdefault("list_samples", []),
                        sample,
                        ("begin_date", "direction"),
                        MAX_LIST_SAMPLES,
                    )

            data["captured_at"] = datetime.now(timezone.utc).isoformat()
            _write(data)
        except Exception as error:  # never log response values
            ctx.log.warn(f"session_capture: response capture failed ({type(error).__name__})")


addons = [SessionCapture()]