#!/usr/bin/env python3
"""Login gate: site BoDs and the equipment catalog reject anonymous calls."""

from __future__ import annotations

import json
import os
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

import auth
import status_server
from site_bod_store import SiteBodStore


def _hash(password: str) -> str:
    return auth.format_password_hash(password, salt=b"testsalt-value!!", n=1024)


class AuthTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        os.environ["BOD_DATA_DIR"] = self.tmp.name
        os.environ["BOD_AUTH_USERNAME"] = "tester"
        os.environ["BOD_AUTH_PASSWORD_HASH"] = _hash("tester-secret")
        os.environ["BOD_AUTH_SESSION_SECRET"] = "test-session-secret"
        os.environ["BOD_AUTH_SESSION_TTL_SEC"] = "43200"
        status_server.configure_store(SiteBodStore(self.tmp.name))
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), status_server.Handler)
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()
        self.base = f"http://127.0.0.1:{self.httpd.server_address[1]}"

    def tearDown(self) -> None:
        self.httpd.shutdown()
        self.httpd.server_close()
        self.tmp.cleanup()

    def _call(
        self,
        path: str,
        *,
        data: bytes | None = None,
        method: str | None = None,
        headers: dict[str, str] | None = None,
        cookie: str | None = None,
    ) -> tuple[int, dict, str]:
        hdrs = dict(headers or {})
        if cookie:
            hdrs["Cookie"] = cookie
        req = urllib.request.Request(self.base + path, data=data, method=method, headers=hdrs)
        try:
            with urllib.request.urlopen(req) as res:
                raw = res.read().decode("utf-8")
                set_cookie = res.headers.get("Set-Cookie") or ""
                return res.status, json.loads(raw) if raw else {}, set_cookie
        except urllib.error.HTTPError as exc:
            raw = exc.read().decode("utf-8")
            set_cookie = exc.headers.get("Set-Cookie") or ""
            body = json.loads(raw) if raw else {}
            return exc.code, body, set_cookie

    def _login(self, username: str, password: str) -> tuple[int, dict, str]:
        return self._call(
            "/api/login",
            data=json.dumps({"username": username, "password": password}).encode(),
            method="POST",
            headers={"Content-Type": "application/json"},
        )

    def test_anonymous_site_and_catalog_are_rejected(self) -> None:
        for method, path, body in (
            ("GET", "/api/site-bods", None),
            ("GET", "/api/equipment-catalog", None),
            ("PUT", "/api/equipment-catalog", b'{"items":[]}'),
            ("POST", "/api/site-bods/migrate", b'{"siteBods":[]}'),
            ("GET", "/api/reachability", None),
            ("GET", "/api/google-drive", None),
        ):
            code, payload, _ = self._call(
                path,
                data=body,
                method=method,
                headers={"Content-Type": "application/json"} if body else None,
            )
            self.assertEqual(code, 401, path)
            self.assertEqual(payload["error"], "unauthorized")
        self.assertFalse((Path(self.tmp.name) / "equipment-catalog.json").exists())
        self.assertFalse((Path(self.tmp.name) / "site-bods" / "index.json").exists())

    def test_wrong_password_is_rejected_without_echoing_it(self) -> None:
        code, payload, cookie = self._login("tester", "not-the-password")
        self.assertEqual(code, 401)
        self.assertEqual(payload, {"error": "invalid_credentials"})
        self.assertNotIn("not-the-password", json.dumps(payload))
        self.assertEqual(cookie, "")
        code, _, _ = self._call("/api/session")
        self.assertEqual(code, 401)

    def test_google_drive_client_id_requires_login_and_drops_a_bad_value(self) -> None:
        code, payload, _ = self._call("/api/google-drive")
        self.assertEqual(code, 401)
        self.assertEqual(payload["error"], "unauthorized")
        code, _, cookie = self._login("tester", "tester-secret")
        self.assertEqual(code, 200)
        session = cookie.split(";", 1)[0]
        os.environ["BOD_GOOGLE_CLIENT_ID"] = "not-a-client <script>"
        try:
            code, payload, _ = self._call("/api/google-drive", cookie=session)
            self.assertEqual(code, 200)
            self.assertEqual(payload, {"clientId": ""})
            self.assertNotIn("script", json.dumps(payload))
            os.environ["BOD_GOOGLE_CLIENT_ID"] = "1234567890-abc.apps.googleusercontent.com"
            code, payload, _ = self._call("/api/google-drive", cookie=session)
            self.assertEqual(code, 200)
            self.assertEqual(payload, {"clientId": "1234567890-abc.apps.googleusercontent.com"})
        finally:
            os.environ.pop("BOD_GOOGLE_CLIENT_ID", None)

    def test_login_cookie_opens_catalog_and_logout_locks_it(self) -> None:
        code, payload, cookie = self._login("tester", "tester-secret")
        self.assertEqual(code, 200)
        self.assertEqual(payload["username"], "tester")
        self.assertNotIn("tester-secret", json.dumps(payload))
        self.assertIn("HttpOnly", cookie)
        self.assertNotIn("tester-secret", cookie)
        session_cookie = cookie.split(";", 1)[0]
        code, catalog, _ = self._call("/api/equipment-catalog", cookie=session_cookie)
        self.assertEqual(code, 200)
        self.assertEqual(catalog["items"], [])
        code, _, cleared = self._call("/api/logout", method="POST", cookie=session_cookie)
        self.assertEqual(code, 200)
        self.assertIn("Max-Age=0", cleared)
        code, _, _ = self._call("/api/equipment-catalog", cookie=session_cookie)
        self.assertEqual(code, 401)
        code, _, _ = self._call(
            "/api/site-bods",
            cookie="bod_session=forged.token",
        )
        self.assertEqual(code, 401)

    def test_expired_session_is_rejected(self) -> None:
        os.environ["BOD_AUTH_SESSION_TTL_SEC"] = "0"
        try:
            code, _, cookie = self._login("tester", "tester-secret")
            self.assertEqual(code, 200)
            code, _, _ = self._call("/api/session", cookie=cookie.split(";", 1)[0])
            self.assertEqual(code, 401)
        finally:
            os.environ["BOD_AUTH_SESSION_TTL_SEC"] = "43200"

    def test_session_key_file_leaves_site_data_in_place(self) -> None:
        catalog = Path(self.tmp.name) / "equipment-catalog.json"
        index = Path(self.tmp.name) / "site-bods" / "index.json"
        index.parent.mkdir(parents=True, exist_ok=True)
        catalog.write_text('{"items":[]}', encoding="utf-8")
        index.write_text('{"ids":["keep"]}', encoding="utf-8")
        os.environ.pop("BOD_AUTH_SESSION_SECRET", None)
        try:
            token = auth.issue_token()
            self.assertEqual(auth.user_from_token(token), "tester")
            self.assertEqual(catalog.read_text(encoding="utf-8"), '{"items":[]}')
            self.assertEqual(index.read_text(encoding="utf-8"), '{"ids":["keep"]}')
            secret = Path(self.tmp.name) / "auth-session-secret"
            self.assertTrue(secret.is_file())
            self.assertNotIn(b"tester-secret", secret.read_bytes())
        finally:
            os.environ["BOD_AUTH_SESSION_SECRET"] = "test-session-secret"


if __name__ == "__main__":
    unittest.main()
