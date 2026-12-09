#!/usr/bin/env python3
"""LAN API: reachability (sessions + source IPs) and site BoD persistence."""

from __future__ import annotations

import json
import os
import re
import threading
import time
import traceback
from collections import defaultdict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlparse

import auth
from site_bod_store import SiteBodError, SiteBodStore

HOST = os.environ.get("BOD_STATUS_HOST", "127.0.0.1")
PORT = int(os.environ.get("BOD_STATUS_PORT", "8090"))
ACCESS_LOG = os.environ.get("BOD_ACCESS_LOG", "/var/log/nginx/bod_access.log")
BUILD_TIME = os.environ.get("BUILD_TIME", "unknown")
SESSION_TTL_SEC = int(os.environ.get("BOD_SESSION_TTL_SEC", str(60 * 60 * 8)))
DATA_DIR = os.environ.get("BOD_DATA_DIR", "/var/lib/bod")
MAX_BODY_BYTES = 32 * 1024 * 1024
# Public OAuth client id. A client secret is not used; the person saving signs in.
_GOOGLE_CLIENT_ID = re.compile(
    r"^[0-9A-Za-z][0-9A-Za-z._-]{0,120}\.apps\.googleusercontent\.com\Z"
)

_store: SiteBodStore | None = None
_SITE_ID = re.compile(r"^/api/site-bods/([^/]+)$")
_SITE_ARTIFACT = re.compile(r"^/api/site-bods/([^/]+)/artifact$")
_SITE_RACK = re.compile(r"^/api/site-bods/([^/]+)/rack$")
_SITE_RENAME = re.compile(r"^/api/site-bods/([^/]+)/rename$")


def configure_store(store: SiteBodStore) -> None:
    global _store
    _store = store


def get_store() -> SiteBodStore:
    global _store
    if _store is None:
        _store = SiteBodStore(DATA_DIR)
    return _store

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


def google_client_id() -> str:
    """OAuth client id for Save to Google Drive, or empty when it is unset or invalid."""
    raw = os.environ.get("BOD_GOOGLE_CLIENT_ID", "").strip()
    if _GOOGLE_CLIENT_ID.fullmatch(raw):
        return raw
    return ""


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

    def _json(
        self,
        code: int,
        payload: dict,
        *,
        set_cookie: str | None = None,
        close: bool = False,
    ) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if set_cookie:
            self.send_header("Set-Cookie", set_cookie)
        if close:
            self.close_connection = True
            self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(body)

    def _path(self) -> str:
        return urlparse(self.path).path.rstrip("/") or "/"

    def _secure(self) -> bool:
        proto = (self.headers.get("X-Forwarded-Proto") or "").split(",")[0].strip().lower()
        return proto == "https"

    def _enforce(self) -> bool:
        """Deny every route except login, logout, and the session check.

        Site BoDs, the equipment catalog, reachability, and any other API
        stay behind the session cookie. A failed check does not read the body.
        """
        path = self._path()
        if (self.command, path) in {
            ("POST", "/api/login"),
            ("POST", "/api/logout"),
            ("GET", "/api/session"),
        }:
            return True
        if auth.user_from_cookie(self.headers.get("Cookie")):
            return True
        self._json(401, {"error": "unauthorized"}, close=True)
        return False

    def _login(self) -> None:
        try:
            length = int(self.headers.get("Content-Length", "0") or "0")
        except ValueError:
            length = -1
        if length < 0 or length > 4096:
            self._json(401, {"error": "invalid_credentials"}, close=True)
            return
        try:
            body = self._read_json_strict() if length else {}
        except Exception:
            self._json(401, {"error": "invalid_credentials"})
            return
        try:
            ok = auth.check_login(body.get("username"), body.get("password"))
        except Exception:
            ok = False
        if not ok:
            self._json(401, {"error": "invalid_credentials"})
            return
        self._json(
            200,
            {"ok": True, "username": auth.configured_username()},
            set_cookie=auth.session_cookie(auth.issue_token(), secure=self._secure()),
        )

    def _logout(self) -> None:
        try:
            length = int(self.headers.get("Content-Length", "0") or "0")
        except ValueError:
            length = 0
        if 0 < length <= 4096:
            self.rfile.read(length)
            length = 0
        try:
            auth.bump_session_epoch()
        except OSError:
            pass
        cookie = auth.clear_cookie(secure=self._secure())
        self._json(200, {"ok": True}, set_cookie=cookie, close=length > 4096)

    def _session(self) -> None:
        user = auth.user_from_cookie(self.headers.get("Cookie"))
        if not user:
            self._json(401, {"error": "unauthorized"})
            return
        self._json(200, {"ok": True, "username": user})

    def _read_body(self) -> bytes:
        length = int(self.headers.get("Content-Length", "0") or "0")
        if length < 0 or length > MAX_BODY_BYTES:
            raise SiteBodError("body_too_large", 413)
        if length == 0:
            return b""
        return self.rfile.read(length)

    def _read_json(self) -> dict:
        try:
            raw = self._read_body()
        except SiteBodError:
            return {}
        if not raw:
            return {}
        try:
            data = json.loads(raw.decode("utf-8"))
            return data if isinstance(data, dict) else {}
        except (json.JSONDecodeError, UnicodeDecodeError):
            return {}

    def _read_json_strict(self) -> dict:
        raw = self._read_body()
        if not raw:
            raise SiteBodError("body_required")
        try:
            data = json.loads(raw.decode("utf-8"))
        except (json.JSONDecodeError, UnicodeDecodeError) as exc:
            raise SiteBodError("invalid_json") from exc
        if not isinstance(data, dict):
            raise SiteBodError("body_must_be_object")
        return data

    def _bytes(self, code: int, payload: bytes, content_type: str, filename: str | None = None) -> None:
        self.send_response(code)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        if filename:
            self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
        self.end_headers()
        self.wfile.write(payload)

    def _site_error(self, exc: Exception) -> None:
        if isinstance(exc, SiteBodError):
            self._json(exc.status, {"error": str(exc)})
            return
        traceback.print_exc()
        self._json(500, {"error": "server_error"})

    def do_GET(self) -> None:  # noqa: N802
        if not self._enforce():
            return
        path = self._path()
        if path == "/api/session":
            self._session()
            return
        if path in ("/api/reachability", "/api/status"):
            self._json(200, build_payload())
            return
        if path == "/api/health":
            self._json(200, {"ok": True, "buildTime": BUILD_TIME})
            return
        if path == "/api/google-drive":
            self._json(200, {"clientId": google_client_id()})
            return
        artifact = _SITE_ARTIFACT.match(path)
        if artifact:
            try:
                data, filename, mime = get_store().artifact_file(unquote(artifact.group(1)))
                self._bytes(200, data, mime, filename)
            except Exception as exc:
                self._site_error(exc)
            return
        if path == "/api/site-bods":
            try:
                self._json(200, get_store().snapshot())
            except Exception as exc:
                self._site_error(exc)
            return
        if path == "/api/equipment-catalog":
            try:
                self._json(200, get_store().read_catalog())
            except Exception as exc:
                self._site_error(exc)
            return
        self._json(404, {"error": "not_found"})

    def do_POST(self) -> None:  # noqa: N802
        if not self._enforce():
            return
        path = self._path()
        if path == "/api/login":
            self._login()
            return
        if path == "/api/logout":
            self._logout()
            return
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
        if path == "/api/site-bods/migrate":
            try:
                body = self._read_json_strict()
                snap, status = get_store().migrate(
                    body.get("siteBods", []),
                    body.get("rackMatrices", []),
                )
                self._json(status, snap)
            except Exception as exc:
                self._site_error(exc)
            return
        rename = _SITE_RENAME.match(path)
        if rename:
            try:
                body = self._read_json_strict()
                saved = get_store().rename(unquote(rename.group(1)), body.get("name"))
                self._json(200, saved)
            except Exception as exc:
                self._site_error(exc)
            return
        self._json(404, {"error": "not_found"})

    def do_PUT(self) -> None:  # noqa: N802
        if not self._enforce():
            return
        path = self._path()
        if path == "/api/equipment-catalog":
            try:
                body = self._read_json_strict()
                saved = get_store().write_catalog(body.get("items"))
                self._json(200, saved)
            except Exception as exc:
                self._site_error(exc)
            return
        rack = _SITE_RACK.match(path)
        if rack:
            try:
                body = self._read_json_strict()
                matrix = body.get("rackMatrix", body)
                saved = get_store().save_rack(unquote(rack.group(1)), matrix)
                self._json(200, saved)
            except Exception as exc:
                self._site_error(exc)
            return
        site = _SITE_ID.match(path)
        if site:
            try:
                body = self._read_json_strict()
                raw = body.get("siteBod", body)
                if not isinstance(raw, dict):
                    raise SiteBodError("site_must_be_object")
                if "artifactBinaryBase64" in raw:
                    artifact = raw.get("artifactBinaryBase64")
                    if not isinstance(artifact, str):
                        raise SiteBodError("artifact_must_be_string")
                else:
                    artifact = None
                rack = body.get("rackMatrix") if "rackMatrix" in body else None
                if rack is not None and not isinstance(rack, dict):
                    raise SiteBodError("rack_must_be_object")
                saved = get_store().upsert(
                    unquote(site.group(1)),
                    raw,
                    artifact=artifact,
                    rack=rack,
                )
                self._json(200, saved)
            except Exception as exc:
                self._site_error(exc)
            return
        self._json(404, {"error": "not_found"})

    def do_DELETE(self) -> None:  # noqa: N802
        if not self._enforce():
            return
        path = self._path()
        site = _SITE_ID.match(path)
        if not site:
            self._json(404, {"error": "not_found"})
            return
        try:
            get_store().delete(unquote(site.group(1)))
            self._json(200, {"ok": True})
        except Exception as exc:
            self._site_error(exc)


def main() -> None:
    if auth.configured():
        print("bod auth: single-account login enabled", flush=True)
    else:
        print(
            "bod auth: login disabled; set BOD_AUTH_USERNAME and BOD_AUTH_PASSWORD_HASH",
            flush=True,
        )
    if google_client_id():
        print("bod google drive: save enabled", flush=True)
    else:
        print("bod google drive: BOD_GOOGLE_CLIENT_ID unset", flush=True)
    get_store()
    httpd = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"bod status listening on {HOST}:{PORT}", flush=True)
    httpd.serve_forever()


if __name__ == "__main__":
    main()
