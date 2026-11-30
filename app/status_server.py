#!/usr/bin/env python3
"""Lightweight LAN reachability helper: sessions + source IPs for the BoD app."""

from __future__ import annotations

import json
import os
import re
import threading
import time
from collections import defaultdict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

HOST = os.environ.get("BOD_STATUS_HOST", "127.0.0.1")
PORT = int(os.environ.get("BOD_STATUS_PORT", "8090"))
ACCESS_LOG = os.environ.get("BOD_ACCESS_LOG", "/var/log/nginx/bod_access.log")
BUILD_TIME = os.environ.get("BUILD_TIME", "unknown")
SESSION_TTL_SEC = int(os.environ.get("BOD_SESSION_TTL_SEC", str(60 * 60 * 8)))

_lock = threading.Lock()
# session_id -> { ip, firstSeen, lastSeen, hits }
_sessions: dict[str, dict] = {}
# ip -> { hits, lastSeen, sessions: set serialized as list on read }
_ips: dict[str, dict] = defaultdict(lambda: {"hits": 0, "lastSeen": 0.0, "sessions": set()})


def _now() -> float:
    return time.time()


def _prune(now: float) -> None:
    stale = [sid for sid, s in _sessions.items() if now - s["lastSeen"] > SESSION_TTL_SEC]
    for sid in stale:
        info = _sessions.pop(sid, None)
        if not info:
            continue
        ip = info["ip"]
        if ip in _ips and sid in _ips[ip]["sessions"]:
            _ips[ip]["sessions"].discard(sid)


def record_hit(ip: str, session_id: str | None) -> None:
    now = _now()
    with _lock:
        _prune(now)
        bucket = _ips[ip]
        bucket["hits"] += 1
        bucket["lastSeen"] = now
        if session_id:
            bucket["sessions"].add(session_id)
            existing = _sessions.get(session_id)
            if existing:
                existing["ip"] = ip
                existing["lastSeen"] = now
                existing["hits"] += 1
            else:
                _sessions[session_id] = {
                    "ip": ip,
                    "firstSeen": now,
                    "lastSeen": now,
                    "hits": 1,
                }


_LOG_RE = re.compile(
    r"^(?P<ip>\S+)\s+\S+\s+\S+\s+\[(?P<time>[^\]]+)\]\s+\"(?P<req>[^\"]*)\"\s+(?P<status>\d+)"
)


def snapshot_from_log() -> dict[str, int]:
    """Unique IPs and request counts from nginx access log (best-effort)."""
    counts: dict[str, int] = defaultdict(int)
    try:
        with open(ACCESS_LOG, "r", encoding="utf-8", errors="replace") as fh:
            for line in fh:
                m = _LOG_RE.match(line.strip())
                if not m:
                    continue
                ip = m.group("ip")
                if ip and ip != "-":
                    counts[ip] += 1
    except FileNotFoundError:
        pass
    except OSError:
        pass
    return dict(counts)


def build_payload() -> dict:
    now = _now()
    with _lock:
        _prune(now)
        sessions = [
            {
                "sessionId": sid,
                "ip": s["ip"],
                "firstSeen": s["firstSeen"],
                "lastSeen": s["lastSeen"],
                "hits": s["hits"],
                "active": now - s["lastSeen"] < 15 * 60,
            }
            for sid, s in sorted(
                _sessions.items(), key=lambda kv: kv[1]["lastSeen"], reverse=True
            )
        ]
        ping_ips = {
            ip: {
                "hits": data["hits"],
                "lastSeen": data["lastSeen"],
                "sessionCount": len(data["sessions"]),
            }
            for ip, data in _ips.items()
        }

    log_ips = snapshot_from_log()
    merged = {}
    for ip, hits in log_ips.items():
        merged[ip] = {
            "ip": ip,
            "accessLogHits": hits,
            "pingHits": ping_ips.get(ip, {}).get("hits", 0),
            "sessionCount": ping_ips.get(ip, {}).get("sessionCount", 0),
            "lastSeen": ping_ips.get(ip, {}).get("lastSeen"),
        }
    for ip, data in ping_ips.items():
        if ip not in merged:
            merged[ip] = {
                "ip": ip,
                "accessLogHits": 0,
                "pingHits": data["hits"],
                "sessionCount": data["sessionCount"],
                "lastSeen": data["lastSeen"],
            }

    active = sum(1 for s in sessions if s["active"])
    return {
        "buildTime": BUILD_TIME,
        "serverTime": now,
        "sessionCount": len(sessions),
        "activeSessionCount": active,
        "uniqueIpCount": len(merged),
        "sessions": sessions,
        "sourceIps": sorted(
            merged.values(),
            key=lambda row: (row.get("lastSeen") or 0, row.get("accessLogHits") or 0),
            reverse=True,
        ),
    }


def client_ip(handler: BaseHTTPRequestHandler) -> str:
    real = handler.headers.get("X-Real-IP")
    if real:
        return real.strip()
    forwarded = handler.headers.get("X-Forwarded-For")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return handler.client_address[0]


class Handler(BaseHTTPRequestHandler):
    server_version = "BodStatus/1.0"

    def log_message(self, fmt: str, *args) -> None:  # quieter
        pass

    def _json(self, code: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self) -> dict:
        length = int(self.headers.get("Content-Length", "0") or "0")
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        try:
            data = json.loads(raw.decode("utf-8"))
            return data if isinstance(data, dict) else {}
        except (json.JSONDecodeError, UnicodeDecodeError):
            return {}

    def do_GET(self) -> None:  # noqa: N802
        path = urlparse(self.path).path
        if path in ("/api/reachability", "/api/status"):
            self._json(200, build_payload())
            return
        if path == "/api/health":
            self._json(200, {"ok": True, "buildTime": BUILD_TIME})
            return
        self._json(404, {"error": "not_found"})

    def do_POST(self) -> None:  # noqa: N802
        path = urlparse(self.path).path
        if path == "/api/ping":
            data = self._read_json()
            sid = data.get("sessionId")
            if not isinstance(sid, str) or not sid.strip():
                sid = None
            else:
                sid = sid.strip()[:80]
            ip = client_ip(self)
            record_hit(ip, sid)
            self._json(
                200,
                {
                    "ok": True,
                    "ip": ip,
                    "sessionId": sid,
                    "buildTime": BUILD_TIME,
                },
            )
            return
        self._json(404, {"error": "not_found"})


def main() -> None:
    httpd = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"bod status listening on {HOST}:{PORT}", flush=True)
    httpd.serve_forever()


if __name__ == "__main__":
    main()
