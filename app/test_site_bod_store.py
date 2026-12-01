#!/usr/bin/env python3
"""Byte-level checks for site BoD files and the HTTP API."""

from __future__ import annotations

import base64
import json
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

import status_server
from site_bod_store import SiteBodStore


DOCX = b"PK\x03\x04docx-bytes\x00\xff\xfe not-json"


class StoreTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.store = SiteBodStore(self.tmp.name)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_docx_bytes_stay_a_file(self) -> None:
        site_id = "bod-docx1"
        self.store.upsert(
            site_id,
            {
                "id": site_id,
                "name": "YVR1",
                "siteCode": "YVR1",
                "artifactFileName": "BoD_YVR1.docx",
                "artifactMimeType": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                "artifactBody": "",
                "artifactBinaryBase64": base64.b64encode(DOCX).decode("ascii"),
            },
            artifact=base64.b64encode(DOCX).decode("ascii"),
            rack={"id": f"rack-{site_id}", "siteBodId": site_id, "cells": {}},
        )
        folder = Path(self.tmp.name) / "site-bods" / site_id
        blob = (folder / "artifact").read_bytes()
        self.assertEqual(blob, DOCX)
        record_text = (folder / "record.json").read_text(encoding="utf-8")
        self.assertNotIn("artifactBinaryBase64", record_text)
        self.assertNotIn(base64.b64encode(DOCX).decode("ascii"), record_text)
        record = json.loads(record_text)
        self.assertEqual(record["artifactFileName"], "BoD_YVR1.docx")
        self.assertEqual(record["artifactBody"], "")
        snap = self.store.snapshot()
        self.assertEqual(snap["siteBods"][0]["artifactBinaryBase64"], base64.b64encode(DOCX).decode("ascii"))
        data, name, mime = self.store.artifact_file(site_id)
        self.assertEqual(data, DOCX)
        self.assertEqual(name, "BoD_YVR1.docx")
        self.assertIn("wordprocessingml", mime)
        self.assertEqual(snap["rackMatrices"][0]["siteBodId"], site_id)

    def test_markdown_stays_text_and_clear_removes_bytes(self) -> None:
        site_id = "bod-md1"
        self.store.upsert(
            site_id,
            {
                "id": site_id,
                "name": "Notes",
                "artifactFileName": "site.md",
                "artifactBody": "# Foundation\n\nhello",
                "artifactBinaryBase64": "",
            },
            artifact="",
            rack=None,
        )
        folder = Path(self.tmp.name) / "site-bods" / site_id
        self.assertFalse((folder / "artifact").exists())
        record = json.loads((folder / "record.json").read_text(encoding="utf-8"))
        self.assertEqual(record["artifactBody"], "# Foundation\n\nhello")
        self.store.upsert(
            site_id,
            {"id": site_id, "name": "Notes", "artifactBody": "# Foundation\n\nhello"},
            artifact=None,
            rack=None,
        )
        self.assertFalse((folder / "artifact").exists())

    def test_migrate_once(self) -> None:
        payload = base64.b64encode(b"PK\x03\x04one").decode("ascii")
        snap, status = self.store.migrate(
            [
                {
                    "id": "bod-mig1",
                    "name": "From browser",
                    "artifactFileName": "a.docx",
                    "artifactBinaryBase64": payload,
                }
            ],
            [],
        )
        self.assertEqual(status, 200)
        self.assertTrue(snap["migrated"])
        self.assertEqual((Path(self.tmp.name) / "site-bods" / "bod-mig1" / "artifact").read_bytes(), b"PK\x03\x04one")
        again, status2 = self.store.migrate(
            [{"id": "bod-mig2", "name": "Second", "artifactBinaryBase64": ""}],
            [],
        )
        self.assertEqual(status2, 409)
        self.assertFalse(again["migrated"])
        self.assertEqual([s["id"] for s in again["siteBods"]], ["bod-mig1"])
        self.assertFalse((Path(self.tmp.name) / "site-bods" / "bod-mig2").exists())

    def test_index_keeps_create_order(self) -> None:
        for site_id in ("bod-one", "bod-two", "bod-three"):
            self.store.upsert(
                site_id,
                {"id": site_id, "name": site_id, "artifactBinaryBase64": ""},
                artifact="",
                rack=None,
            )
        index = json.loads((Path(self.tmp.name) / "site-bods" / "index.json").read_text())
        self.assertEqual(index["ids"], ["bod-one", "bod-two", "bod-three"])
        self.store.upsert(
            "bod-two",
            {"id": "bod-two", "name": "renamed", "artifactBinaryBase64": ""},
            artifact="",
            rack=None,
        )
        index = json.loads((Path(self.tmp.name) / "site-bods" / "index.json").read_text())
        self.assertEqual(index["ids"], ["bod-one", "bod-two", "bod-three"])
        self.assertEqual(
            [s["id"] for s in self.store.snapshot()["siteBods"]],
            ["bod-one", "bod-two", "bod-three"],
        )

    def test_delete_removes_files(self) -> None:
        self.store.upsert("bod-del1", {"id": "bod-del1", "name": "X", "artifactBinaryBase64": ""}, artifact="", rack=None)
        self.store.delete("bod-del1")
        self.assertFalse((Path(self.tmp.name) / "site-bods" / "bod-del1").exists())
        self.assertEqual(self.store.snapshot()["siteBods"], [])


class ApiTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        status_server.configure_store(SiteBodStore(self.tmp.name))
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), status_server.Handler)
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()
        self.base = f"http://127.0.0.1:{self.httpd.server_address[1]}"

    def tearDown(self) -> None:
        self.httpd.shutdown()
        self.httpd.server_close()
        self.tmp.cleanup()

    def test_put_get_artifact_bytes(self) -> None:
        raw = b"PK\x03\x04http-roundtrip\x00\x01"
        body = json.dumps(
            {
                "siteBod": {
                    "id": "bod-http1",
                    "name": "HTTP",
                    "siteCode": "HTTP1",
                    "artifactFileName": "round.docx",
                    "artifactMimeType": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                    "artifactBody": "",
                    "artifactBinaryBase64": base64.b64encode(raw).decode("ascii"),
                },
                "rackMatrix": {"id": "rack-bod-http1", "siteBodId": "bod-http1", "siteLabel": "HTTP1"},
            }
        ).encode("utf-8")
        req = urllib.request.Request(
            self.base + "/api/site-bods/bod-http1",
            data=body,
            method="PUT",
            headers={"Content-Type": "application/json"},
        )
        with urllib.request.urlopen(req) as res:
            saved = json.loads(res.read().decode("utf-8"))
        self.assertEqual(saved["siteBod"]["artifactBinaryBase64"], base64.b64encode(raw).decode("ascii"))
        with urllib.request.urlopen(self.base + "/api/site-bods/bod-http1/artifact") as res:
            downloaded = res.read()
            disposition = res.headers["Content-Disposition"]
        self.assertEqual(downloaded, raw)
        self.assertIn("round.docx", disposition)
        record = (Path(self.tmp.name) / "site-bods" / "bod-http1" / "record.json").read_text(encoding="utf-8")
        self.assertNotIn("artifactBinaryBase64", record)
        self.assertNotIn(base64.b64encode(raw).decode("ascii"), record)

    def test_ping_still_works(self) -> None:
        req = urllib.request.Request(
            self.base + "/api/ping",
            data=b'{"sessionId":"abc"}',
            method="POST",
            headers={"Content-Type": "application/json"},
        )
        with urllib.request.urlopen(req) as res:
            payload = json.loads(res.read().decode("utf-8"))
        self.assertTrue(payload["ok"])
        self.assertEqual(payload["sessionId"], "abc")

    def test_bad_id_rejected(self) -> None:
        req = urllib.request.Request(
            self.base + "/api/site-bods/migrate",
            data=b'{"siteBod":{"name":"nope"}}',
            method="PUT",
            headers={"Content-Type": "application/json"},
        )
        with self.assertRaises(urllib.error.HTTPError) as ctx:
            urllib.request.urlopen(req)
        self.assertEqual(ctx.exception.code, 400)


if __name__ == "__main__":
    unittest.main()
