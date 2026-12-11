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
        os.environ.pop("BOD_AUTH_USERNAME_2", None)
        os.environ.pop("BOD_AUTH_PASSWORD_HASH_2", None)
        os.environ.pop("BOD_AUTH_USERNAME_3", None)
        os.environ.pop("BOD_AUTH_PASSWORD_HASH_3", None)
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

    def test_second_account_signs_in_beside_the_first(self) -> None:
        os.environ["BOD_AUTH_USERNAME_2"] = "tpm"
        os.environ["BOD_AUTH_PASSWORD_HASH_2"] = _hash("second-secret")
        code, payload, cookie = self._login("tester", "tester-secret")
        self.assertEqual(code, 200)
        self.assertEqual(payload["username"], "tester")
        self.assertNotIn("tester-secret", json.dumps(payload))
        self.assertNotIn("second-secret", cookie)
        session = cookie.split(";", 1)[0]
        code, body, _ = self._call("/api/session", cookie=session)
        self.assertEqual(code, 200)
        self.assertEqual(body["username"], "tester")

        code, payload, cookie = self._login("tpm", "second-secret")
        self.assertEqual(code, 200)
        self.assertEqual(payload["username"], "tpm")
        self.assertNotIn("second-secret", json.dumps(payload))
        self.assertNotIn("second-secret", cookie)
        session = cookie.split(";", 1)[0]
        code, body, _ = self._call("/api/session", cookie=session)
        self.assertEqual(code, 200)
        self.assertEqual(body["username"], "tpm")
        code, catalog, _ = self._call("/api/equipment-catalog", cookie=session)
        self.assertEqual(code, 200)
        self.assertEqual(catalog["items"], [])

        for username, password in (
            ("tester", "not-the-password"),
            ("tpm", "not-the-password"),
            ("tester", "second-secret"),
            ("tpm", "tester-secret"),
            ("someone", "tester-secret"),
            ("someone", "second-secret"),
        ):
            code, payload, cookie = self._login(username, password)
            self.assertEqual(code, 401, username)
            self.assertEqual(payload, {"error": "invalid_credentials"})
            self.assertEqual(cookie, "")
            self.assertNotIn(password, json.dumps(payload))

        self.assertEqual(auth.user_from_token(auth.issue_token()), "tester")
        self.assertEqual(auth.user_from_token(auth.issue_token("tpm")), "tpm")
        with self.assertRaises(RuntimeError):
            auth.issue_token("nobody")

    def test_bad_second_hash_leaves_the_first_account(self) -> None:
        os.environ["BOD_AUTH_USERNAME_2"] = "tpm"
        os.environ["BOD_AUTH_PASSWORD_HASH_2"] = "not-a-hash"
        code, payload, _ = self._login("tester", "tester-secret")
        self.assertEqual(code, 200)
        self.assertEqual(payload["username"], "tester")
        code, payload, cookie = self._login("tpm", "tester-secret")
        self.assertEqual(code, 401)
        self.assertEqual(payload, {"error": "invalid_credentials"})
        self.assertEqual(cookie, "")

    def test_third_account_signs_in_beside_the_others(self) -> None:
        os.environ["BOD_AUTH_USERNAME_2"] = "tpm"
        os.environ["BOD_AUTH_PASSWORD_HASH_2"] = _hash("second-secret")
        os.environ["BOD_AUTH_USERNAME_3"] = "drew"
        os.environ["BOD_AUTH_PASSWORD_HASH_3"] = _hash("third-secret")
        for username, password in (
            ("tester", "tester-secret"),
            ("tpm", "second-secret"),
            ("drew", "third-secret"),
        ):
            code, payload, cookie = self._login(username, password)
            self.assertEqual(code, 200, username)
            self.assertEqual(payload["username"], username)
            self.assertNotIn(password, json.dumps(payload))
            self.assertNotIn(password, cookie)
            session = cookie.split(";", 1)[0]
            code, body, _ = self._call("/api/session", cookie=session)
            self.assertEqual(code, 200, username)
            self.assertEqual(body["username"], username)

        for username, password in (
            ("tester", "not-the-password"),
            ("tpm", "not-the-password"),
            ("drew", "not-the-password"),
            ("tester", "third-secret"),
            ("tpm", "third-secret"),
            ("drew", "tester-secret"),
            ("drew", "second-secret"),
            ("someone", "third-secret"),
        ):
            code, payload, cookie = self._login(username, password)
            self.assertEqual(code, 401, username)
            self.assertEqual(payload, {"error": "invalid_credentials"})
            self.assertEqual(cookie, "")
            self.assertNotIn(password, json.dumps(payload))

        self.assertEqual(auth.user_from_token(auth.issue_token()), "tester")
        self.assertEqual(auth.user_from_token(auth.issue_token("tpm")), "tpm")
        self.assertEqual(auth.user_from_token(auth.issue_token("drew")), "drew")


if __name__ == "__main__":
    unittest.main()
