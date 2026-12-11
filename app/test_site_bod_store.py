#!/usr/bin/env python3
"""Byte-level checks for site BoD files and the HTTP API."""

from __future__ import annotations

import base64
import io
import json
import os
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
import zipfile
from http.server import ThreadingHTTPServer
from pathlib import Path

import auth
import status_server
from site_bod_store import SiteBodError, SiteBodStore, canonical_failures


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

    def _approved(self, **over: object) -> dict:
        rack_line = {"quantity": 1, "standard": '19" rack', "cooling": "liquid"}
        subnet_line = [{"subnet": "10.1.0.0/24", "vlan": "100"}]
        site: dict = {
            "templateId": "tmpl-canonical",
            "name": "Hall A",
            "preparedBy": "Lightning AI",
            "projectType": "New",
            "projectDetail": "Hall A build",
            "targetUse": "Eng/dev",
            "rackElevation": "https://example.com/elevation",
            "rackLayout": "https://example.com/layout",
            "p2pMatrix": "https://example.com/p2p",
            "siteCode": "YVR1",
            "location": "Vancouver, Canada",
            "powerBudgetMw": 10,
            "coolingCapability": "liquid",
            "gpuFamily": "B300",
            "oemOdm": "Dell",
            "gpuRail": "Rack Server / HGX",
            "hgxNodeCount": 8,
            "gpuCount": 64,
            "suCount": 1,
            "eastWestFabric": "InfiniBand",
            "sla": "99.9% availability",
            "coolant": "PG25",
            "coolingMode": "liquid",
            "cduTopology": "end-of-row",
            "cduRedundancy": "N+1",
            "coolantInletC": 25,
            "coolantReturnMaxC": 45,
            "cduConnectorValveType": "UQD",
            "cduHoseLength": "2 m",
            "cduHoseDiameter": "1 in",
            "cduConnection": "top",
            "inRackCduVendors": "Dell, Super Micro",
            "endOfRowCduVendors": "Vertiv",
            "rdhxVendor": "Motivair",
            "rdhxConnectorType": "UQD",
            "rdhxLiquidFeed": "top",
            "rdhxPowerFeed": "bottom",
            "airInletTemperature": "18-27 C",
            "airCfmRequirements": "12000 CFM",
            "status": "approved",
            "approvedBy": "A. Engineer",
            "approvedAt": "2026-12-05T20:00:00.000Z",
            "northSouth": {"leafCount": 2},
            "eastWest": {"leafCount": 2},
            "management": {"leafCount": 1},
            "transceivers": {
                "northSouth": {
                    "hostToLeaf": 8,
                    "leafToSpine": 4,
                    "spineToEdge": 2,
                    "opticType": "MMF",
                },
                "eastWest": {
                    "hostToLeaf": 16,
                    "leafToSpine": 8,
                    "spineToSuperspine": 4,
                    "opticType": "SMF",
                },
                "management": {"switchToAggregation": 2},
            },
            "subnetVlans": {
                "frontEnd": subnet_line,
                "services": [{"subnet": "10.2.0.0/24", "vlan": "200"}],
                "storage": [{"subnet": "10.3.0.0/24", "vlan": "300"}],
                "backend": [{"subnet": "10.4.0.0/24", "vlan": "400", "role": "Switches"}],
                "management": [{"subnet": "10.5.0.0/24", "vlan": "500"}],
            },
            "cpu": {
                "nodeCount": 4,
                "rackCount": 1,
                "vendor": "Dell",
                "currentStandardVersion": "2.0",
                "notes": "",
            },
            "storage": {
                "nodeCount": 4,
                "capacityPb": 1,
                "rackCount": 1,
                "vendor": "Dell",
                "currentStandardVersion": "1.0",
                "notes": "",
            },
            "edgeNetwork": {"scope": "Not in scope"},
            "netris": {"scope": "Not in scope"},
            "racks": {
                "gpu": rack_line,
                "cpu": rack_line,
                "storage": rack_line,
                "edge": rack_line,
                "demarc": rack_line,
                "eastWestNetwork": rack_line,
                "northSouthNetwork": rack_line,
                "expansion": rack_line,
                "cooling": "liquid",
            },
            "validation": {"checkedAt": "2026-12-05T20:00:00.000Z", "failures": []},
        }
        site.update(over)
        return site

    def test_draft_saves_while_checks_fail(self) -> None:
        saved = self.store.upsert(
            "bod-draft",
            {"name": "Draft", "status": "draft", "sla": ""},
            artifact=None,
            rack=None,
        )
        self.assertEqual(saved["siteBod"]["status"], "draft")
        self.assertEqual(saved["siteBod"]["management"]["leafCount"], 0)

    def test_approval_blocked_when_sla_missing(self) -> None:
        with self.assertRaises(SiteBodError) as ctx:
            self.store.upsert(
                "bod-block",
                self._approved(sla=""),
                artifact=None,
                rack=None,
            )
        self.assertEqual(str(ctx.exception), "approval_blocked_by_validation")
        self.assertFalse((Path(self.tmp.name) / "site-bods" / "bod-block").exists())

    def test_approval_records_who_and_when(self) -> None:
        saved = self.store.upsert("bod-ok", self._approved(), artifact=None, rack=None)
        site = saved["siteBod"]
        self.assertEqual(site["status"], "approved")
        self.assertEqual(site["approvedBy"], "A. Engineer")
        self.assertEqual(site["approvedAt"], "2026-12-05T20:00:00.000Z")

    def test_legacy_arb_status_becomes_issued(self) -> None:
        saved = self.store.upsert(
            "bod-arb",
            {"name": "Old", "status": "ARB approved"},
            artifact=None,
            rack=None,
        )
        self.assertEqual(saved["siteBod"]["status"], "issued")
        self.assertEqual(saved["siteBod"]["approvedBy"], "")

    def test_catalog_round_trip(self) -> None:
        saved = self.store.write_catalog(
            [
                {
                    "id": "gpu-node",
                    "role": "GPU node",
                    "partNumber": "BOD-GPU-NODE",
                    "description": "node",
                    "quantitySource": "gpuNodes",
                }
            ]
        )
        self.assertEqual(saved["items"][0]["partNumber"], "BOD-GPU-NODE")
        path = Path(self.tmp.name) / "equipment-catalog.json"
        self.assertTrue(path.is_file())
        again = SiteBodStore(self.tmp.name).read_catalog()
        self.assertEqual(again["items"][0]["quantitySource"], "gpuNodes")


    def test_partial_record_still_opens(self) -> None:
        saved = self.store.upsert(
            "bod-partial",
            {"name": "Partial", "gpuFamily": "B300", "suCount": 1},
            artifact=None,
            rack=None,
        )
        site = saved["siteBod"]
        self.assertEqual(site["coolant"], "")
        self.assertEqual(site["sla"], "")
        self.assertEqual(site["cpu"]["nodeCount"], 0)
        self.assertEqual(site["cpu"]["vendor"], "")
        self.assertEqual(site["cpu"]["currentStandardVersion"], "")
        self.assertEqual(site["storage"]["nodeCount"], 0)
        self.assertEqual(site["storage"]["capacityPb"], 0)
        self.assertEqual(site["storage"]["vendor"], "")
        self.assertEqual(site["storage"]["currentStandardVersion"], "")
        self.assertEqual(site["coolingCapability"], "")
        self.assertEqual(site["cduTopology"], "")
        self.assertNotIn("ipSubnet", site)
        self.assertNotIn("vlan", site)
        for key in ("frontEnd", "services", "storage", "management"):
            self.assertEqual(
                site["subnetVlans"][key],
                [{"notApplicable": False, "subnet": "", "vlan": ""}],
            )
        self.assertEqual(
            site["subnetVlans"]["backend"],
            [{"notApplicable": False, "subnet": "", "vlan": "", "role": ""}],
        )
        self.assertIs(site["cpu"]["notApplicable"], False)
        self.assertIs(site["storage"]["notApplicable"], False)
        self.assertIs(site["transceivers"]["northSouth"]["notApplicable"], False)
        self.assertIs(site["transceivers"]["eastWest"]["notApplicable"], False)
        self.assertIsNone(site["netris"]["softgateCount"])
        self.assertEqual(site["netris"]["placement"], "")
        self.assertIs(site["racks"]["gpu"]["notApplicable"], False)
        self.assertEqual(site["northSouth"]["leafCount"], 0)
        self.assertEqual(site["hgxNodeCount"], 72)
        self.assertEqual(site["gpuCount"], 576)
        self.assertEqual(site["projectType"], "")
        self.assertEqual(site["projectDetail"], "")
        self.assertEqual(site["targetUse"], "")
        self.assertEqual(site["preparedBy"], "")
        self.assertEqual(site["oemOdm"], "")
        self.assertEqual(site["gpuFamily"], "B300")
        self.assertEqual(site["id"], "bod-partial")

    def test_project_scope_persists_and_older_records_stay_empty(self) -> None:
        saved = self.store.upsert(
            "bod-scope",
            {
                "name": "Scope",
                "projectType": "Refit",
                "projectDetail": "Replace the hall cooling loop.",
                "targetUse": "On Demand",
            },
            artifact=None,
            rack=None,
        )
        site = saved["siteBod"]
        self.assertEqual(site["projectType"], "Refit")
        self.assertEqual(site["projectDetail"], "Replace the hall cooling loop.")
        self.assertEqual(site["targetUse"], "On Demand")
        record_path = Path(self.tmp.name) / "site-bods" / "bod-scope" / "record.json"
        on_disk = json.loads(record_path.read_text(encoding="utf-8"))
        self.assertEqual(on_disk["projectType"], "Refit")
        self.assertEqual(on_disk["projectDetail"], "Replace the hall cooling loop.")
        self.assertEqual(on_disk["targetUse"], "On Demand")
        again = SiteBodStore(self.tmp.name).snapshot()
        found = next(row for row in again["siteBods"] if row["id"] == "bod-scope")
        self.assertEqual(found["projectType"], "Refit")
        self.assertEqual(found["projectDetail"], "Replace the hall cooling loop.")
        self.assertEqual(found["targetUse"], "On Demand")
        for choice in ("Eng/dev", "Reserved", "Lightning Platform"):
            updated = self.store.upsert(
                "bod-scope",
                {
                    "name": "Scope",
                    "projectType": "Refit",
                    "projectDetail": "Replace the hall cooling loop.",
                    "targetUse": choice,
                },
                artifact=None,
                rack=None,
            )
            self.assertEqual(updated["siteBod"]["targetUse"], choice)

        rejected = self.store.upsert(
            "bod-scope-bad",
            {
                "name": "Bad type",
                "projectType": "Upgrade",
                "projectDetail": 12,
                "targetUse": "Production",
            },
            artifact=None,
            rack=None,
        )
        self.assertEqual(rejected["siteBod"]["projectType"], "")
        self.assertEqual(rejected["siteBod"]["projectDetail"], "")
        self.assertEqual(rejected["siteBod"]["targetUse"], "")

        folder = Path(self.tmp.name) / "site-bods" / "bod-old"
        folder.mkdir(parents=True)
        (folder / "record.json").write_text(
            json.dumps(
                {"id": "bod-old", "name": "Before project scope", "siteCode": "OLD1"}
            )
            + "\n",
            encoding="utf-8",
        )
        opened = SiteBodStore(self.tmp.name).snapshot()
        old = next(row for row in opened["siteBods"] if row["id"] == "bod-old")
        self.assertEqual(old["name"], "Before project scope")
        self.assertEqual(old["siteCode"], "OLD1")
        self.assertEqual(old["projectType"], "")
        self.assertEqual(old["projectDetail"], "")
        self.assertEqual(old["targetUse"], "")
        raw = json.loads((folder / "record.json").read_text(encoding="utf-8"))
        self.assertNotIn("projectType", raw)
        self.assertNotIn("projectDetail", raw)
        self.assertNotIn("targetUse", raw)

    def test_prepared_by_persists_and_older_records_stay_empty(self) -> None:
        saved = self.store.upsert(
            "bod-prep",
            {"name": "Prep", "preparedBy": " Lightning AI "},
            artifact=None,
            rack=None,
        )
        self.assertEqual(saved["siteBod"]["preparedBy"], " Lightning AI ")
        record_path = Path(self.tmp.name) / "site-bods" / "bod-prep" / "record.json"
        on_disk = json.loads(record_path.read_text(encoding="utf-8"))
        self.assertEqual(on_disk["preparedBy"], " Lightning AI ")
        again = SiteBodStore(self.tmp.name).snapshot()
        found = next(row for row in again["siteBods"] if row["id"] == "bod-prep")
        self.assertEqual(found["preparedBy"], " Lightning AI ")

        blank = self.store.upsert(
            "bod-prep-blank",
            {"name": "No preparer", "preparedBy": "   "},
            artifact=None,
            rack=None,
        )
        self.assertEqual(blank["siteBod"]["preparedBy"], "   ")
        name_row = next(row for row in canonical_failures(blank["siteBod"]) if row["id"] == "site-project-name")
        self.assertIn("Prepared by is required.", name_row["detail"])

        rejected = self.store.upsert(
            "bod-prep-bad",
            {"name": "Bad", "preparedBy": 12},
            artifact=None,
            rack=None,
        )
        self.assertEqual(rejected["siteBod"]["preparedBy"], "")

        folder = Path(self.tmp.name) / "site-bods" / "bod-old-prep"
        folder.mkdir(parents=True)
        (folder / "record.json").write_text(
            json.dumps({"id": "bod-old-prep", "name": "Before prepared by", "siteCode": "OLD3"})
            + "\n",
            encoding="utf-8",
        )
        opened = SiteBodStore(self.tmp.name).snapshot()
        old = next(row for row in opened["siteBods"] if row["id"] == "bod-old-prep")
        self.assertEqual(old["name"], "Before prepared by")
        self.assertEqual(old["preparedBy"], "")
        raw = json.loads((folder / "record.json").read_text(encoding="utf-8"))
        self.assertNotIn("preparedBy", raw)

        named = canonical_failures({"templateId": "tmpl-canonical", "name": "Hall A"})
        named_row = next(row for row in named if row["id"] == "site-project-name")
        self.assertIn("Prepared by is required.", named_row["detail"])
        self.assertNotIn(
            "site-project-name",
            {row["id"] for row in canonical_failures(self._approved(status="draft"))},
        )

    def test_login_user_missing_on_old_records_and_not_invented(self) -> None:
        folder = Path(self.tmp.name) / "site-bods" / "bod-old-login"
        folder.mkdir(parents=True)
        record_path = folder / "record.json"
        record_path.write_text(
            json.dumps({"id": "bod-old-login", "name": "Before login user", "siteCode": "OLD4"})
            + "\n",
            encoding="utf-8",
        )
        before = record_path.read_bytes()
        opened = SiteBodStore(self.tmp.name).snapshot()
        old = next(row for row in opened["siteBods"] if row["id"] == "bod-old-login")
        self.assertEqual(old["name"], "Before login user")
        self.assertEqual(old["loginUser"], "")
        self.assertEqual(record_path.read_bytes(), before)
        self.assertNotIn("loginUser", json.loads(before))

        rejected = self.store.upsert(
            "bod-login-bad",
            {"name": "Bad login", "loginUser": 12, "password": "do-not-store-this"},
            artifact=None,
            rack=None,
        )
        self.assertEqual(rejected["siteBod"]["loginUser"], "")
        rejected_text = (
            Path(self.tmp.name) / "site-bods" / "bod-login-bad" / "record.json"
        ).read_text(encoding="utf-8")
        self.assertNotIn("loginUser", json.loads(rejected_text))
        self.assertNotIn("do-not-store-this", rejected_text)
        self.assertNotIn("password", rejected_text)

        kept = self.store.upsert(
            "bod-login-kept",
            {"name": "Kept login", "loginUser": "tpm"},
            artifact=None,
            rack=None,
        )
        self.assertEqual(kept["siteBod"]["loginUser"], "tpm")
        kept_disk = json.loads(
            (Path(self.tmp.name) / "site-bods" / "bod-login-kept" / "record.json").read_text(
                encoding="utf-8"
            )
        )
        self.assertEqual(kept_disk["loginUser"], "tpm")
        self.assertNotIn("password", kept_disk)

    def test_project_documentation_urls_persist_and_older_records_stay_empty(self) -> None:
        saved = self.store.upsert(
            "bod-docs",
            {
                "name": "Docs",
                "rackElevation": "https://files.example.com/rack-elevation",
                "rackLayout": " http://files.example.com/rack-layout.pdf ",
                "p2pMatrix": "https://files.example.com/p2p",
            },
            artifact=None,
            rack=None,
        )
        site = saved["siteBod"]
        self.assertEqual(site["rackElevation"], "https://files.example.com/rack-elevation")
        self.assertEqual(site["rackLayout"], "http://files.example.com/rack-layout.pdf")
        self.assertEqual(site["p2pMatrix"], "https://files.example.com/p2p")
        record_path = Path(self.tmp.name) / "site-bods" / "bod-docs" / "record.json"
        on_disk = json.loads(record_path.read_text(encoding="utf-8"))
        self.assertEqual(on_disk["rackElevation"], "https://files.example.com/rack-elevation")
        self.assertEqual(on_disk["rackLayout"], "http://files.example.com/rack-layout.pdf")
        self.assertEqual(on_disk["p2pMatrix"], "https://files.example.com/p2p")
        again = SiteBodStore(self.tmp.name).snapshot()
        found = next(row for row in again["siteBods"] if row["id"] == "bod-docs")
        self.assertEqual(found["rackElevation"], "https://files.example.com/rack-elevation")
        self.assertEqual(found["rackLayout"], "http://files.example.com/rack-layout.pdf")
        self.assertEqual(found["p2pMatrix"], "https://files.example.com/p2p")

        empty = self.store.upsert(
            "bod-docs-empty",
            {"name": "Empty docs"},
            artifact=None,
            rack=None,
        )
        self.assertEqual(empty["siteBod"]["rackElevation"], "")
        self.assertEqual(empty["siteBod"]["rackLayout"], "")
        self.assertEqual(empty["siteBod"]["p2pMatrix"], "")

        for bad in ("not a url", "ftp://files.example.com/layout", "example.com/rack"):
            with self.assertRaises(SiteBodError) as ctx:
                self.store.upsert(
                    "bod-docs-bad",
                    {"name": "Bad url", "rackElevation": bad},
                    artifact=None,
                    rack=None,
                )
            self.assertEqual(str(ctx.exception), "documentation_url_invalid")
        self.assertFalse((Path(self.tmp.name) / "site-bods" / "bod-docs-bad").exists())

        folder = Path(self.tmp.name) / "site-bods" / "bod-old-docs"
        folder.mkdir(parents=True)
        (folder / "record.json").write_text(
            json.dumps(
                {"id": "bod-old-docs", "name": "Before documentation", "siteCode": "OLD2"}
            )
            + "\n",
            encoding="utf-8",
        )
        opened = SiteBodStore(self.tmp.name).snapshot()
        old = next(row for row in opened["siteBods"] if row["id"] == "bod-old-docs")
        self.assertEqual(old["name"], "Before documentation")
        self.assertEqual(old["siteCode"], "OLD2")
        self.assertEqual(old["rackElevation"], "")
        self.assertEqual(old["rackLayout"], "")
        self.assertEqual(old["p2pMatrix"], "")
        raw = json.loads((folder / "record.json").read_text(encoding="utf-8"))
        self.assertNotIn("rackElevation", raw)
        self.assertNotIn("rackLayout", raw)
        self.assertNotIn("p2pMatrix", raw)

    def test_oem_odm_persists_and_older_records_stay_empty(self) -> None:
        saved = self.store.upsert(
            "bod-oem",
            {"name": "OEM", "gpuFamily": "B300", "suCount": 1, "oemOdm": "SuperMicro"},
            artifact=None,
            rack=None,
        )
        site = saved["siteBod"]
        self.assertEqual(site["oemOdm"], "SuperMicro")
        self.assertEqual(site["gpuFamily"], "B300")
        self.assertEqual(site["gpuRail"], "HGX / NVL8 rack server")
        self.assertEqual(site["gpuCount"], 576)
        record_path = Path(self.tmp.name) / "site-bods" / "bod-oem" / "record.json"
        on_disk = json.loads(record_path.read_text(encoding="utf-8"))
        self.assertEqual(on_disk["oemOdm"], "SuperMicro")
        again = SiteBodStore(self.tmp.name).snapshot()
        found = next(row for row in again["siteBods"] if row["id"] == "bod-oem")
        self.assertEqual(found["oemOdm"], "SuperMicro")
        self.assertEqual(found["gpuFamily"], "B300")

        for choice in ("Dell", "HPE", "Lenovo", "ODM"):
            updated = self.store.upsert(
                "bod-oem",
                {"name": "OEM", "gpuFamily": "B300", "suCount": 1, "oemOdm": choice},
                artifact=None,
                rack=None,
            )
            self.assertEqual(updated["siteBod"]["oemOdm"], choice)
            self.assertEqual(updated["siteBod"]["gpuFamily"], "B300")
            self.assertEqual(updated["siteBod"]["gpuCount"], 576)

        rejected = self.store.upsert(
            "bod-oem-bad",
            {"name": "Bad OEM", "gpuFamily": "GB300", "suCount": 1, "oemOdm": "Super Micro"},
            artifact=None,
            rack=None,
        )
        self.assertEqual(rejected["siteBod"]["oemOdm"], "")
        self.assertEqual(rejected["siteBod"]["gpuFamily"], "GB300")
        self.assertEqual(rejected["siteBod"]["gpuRail"], "Rack Scale / NVL72")
        self.assertEqual(rejected["siteBod"]["gpuCount"], 1152)

        folder = Path(self.tmp.name) / "site-bods" / "bod-old-oem"
        folder.mkdir(parents=True)
        (folder / "record.json").write_text(
            json.dumps({"id": "bod-old-oem", "name": "Before OEM", "gpuFamily": "H100"})
            + "\n",
            encoding="utf-8",
        )
        opened = SiteBodStore(self.tmp.name).snapshot()
        old = next(row for row in opened["siteBods"] if row["id"] == "bod-old-oem")
        self.assertEqual(old["name"], "Before OEM")
        self.assertEqual(old["gpuFamily"], "H100")
        self.assertEqual(old["oemOdm"], "")
        raw = json.loads((folder / "record.json").read_text(encoding="utf-8"))
        self.assertNotIn("oemOdm", raw)

    def test_cpu_storage_vendor_version_and_total_pb_persist(self) -> None:
        saved = self.store.upsert(
            "bod-cpu-stor",
            {
                "name": "CPU and storage",
                "cpu": {
                    "nodeCount": 4,
                    "rackCount": 1,
                    "vendor": "Dell",
                    "currentStandardVersion": "CPU Node 2.0",
                    "notes": "air",
                },
                "storage": {
                    "nodeCount": 8,
                    "rackCount": 2,
                    "capacityPb": 3.5,
                    "vendor": "VAST",
                    "currentStandardVersion": "Storage 2.0",
                    "notes": "scratch",
                },
            },
            artifact=None,
            rack=None,
        )
        site = saved["siteBod"]
        self.assertEqual(site["cpu"]["vendor"], "Dell")
        self.assertEqual(site["cpu"]["currentStandardVersion"], "CPU Node 2.0")
        self.assertEqual(site["storage"]["vendor"], "VAST")
        self.assertEqual(site["storage"]["currentStandardVersion"], "Storage 2.0")
        self.assertEqual(site["storage"]["capacityPb"], 3.5)
        record_path = Path(self.tmp.name) / "site-bods" / "bod-cpu-stor" / "record.json"
        on_disk = json.loads(record_path.read_text(encoding="utf-8"))
        self.assertEqual(on_disk["cpu"]["vendor"], "Dell")
        self.assertEqual(on_disk["cpu"]["currentStandardVersion"], "CPU Node 2.0")
        self.assertEqual(on_disk["storage"]["vendor"], "VAST")
        self.assertEqual(on_disk["storage"]["currentStandardVersion"], "Storage 2.0")
        self.assertEqual(on_disk["storage"]["capacityPb"], 3.5)
        again = SiteBodStore(self.tmp.name).snapshot()
        found = next(row for row in again["siteBods"] if row["id"] == "bod-cpu-stor")
        self.assertEqual(found["storage"]["capacityPb"], 3.5)
        self.assertEqual(found["cpu"]["currentStandardVersion"], "CPU Node 2.0")

        legacy = self.store.upsert(
            "bod-legacy-pb",
            {
                "name": "Legacy PB",
                "storage": {"nodeCount": 2, "capacityPb": 12, "rackCount": 1},
            },
            artifact=None,
            rack=None,
        )
        old = legacy["siteBod"]
        self.assertEqual(old["storage"]["capacityPb"], 12)
        self.assertEqual(old["storage"]["vendor"], "")
        self.assertEqual(old["storage"]["currentStandardVersion"], "")
        self.assertEqual(old["cpu"]["vendor"], "")
        self.assertEqual(old["cpu"]["currentStandardVersion"], "")

    def test_edge_network_and_netris_persist(self) -> None:
        saved = self.store.upsert(
            "bod-edge-netris",
            {
                "name": "Edge and Netris",
                "edgeNetwork": {
                    "scope": "In scope",
                    "role": "Internet edge",
                    "technology": "Ethernet 100 GbE",
                    "topology": "Border pair",
                    "rackCount": 2,
                    "notes": "peering",
                },
                "netris": {
                    "scope": "In scope",
                    "version": "3.4",
                    "deployment": "HA cluster",
                    "controllerCount": 3,
                    "placement": "CPU rack",
                    "notes": "underlay intent",
                },
            },
            artifact=None,
            rack=None,
        )
        site = saved["siteBod"]
        self.assertEqual(site["edgeNetwork"]["role"], "Internet edge")
        self.assertEqual(site["edgeNetwork"]["rackCount"], 2)
        self.assertEqual(site["netris"]["version"], "3.4")
        self.assertEqual(site["netris"]["deployment"], "HA cluster")
        self.assertEqual(site["netris"]["controllerCount"], 3)
        record_path = Path(self.tmp.name) / "site-bods" / "bod-edge-netris" / "record.json"
        on_disk = json.loads(record_path.read_text(encoding="utf-8"))
        self.assertEqual(on_disk["edgeNetwork"]["topology"], "Border pair")
        self.assertEqual(on_disk["netris"]["placement"], "CPU rack")
        again = SiteBodStore(self.tmp.name).snapshot()
        found = next(row for row in again["siteBods"] if row["id"] == "bod-edge-netris")
        self.assertEqual(found["edgeNetwork"]["notes"], "peering")
        self.assertEqual(found["netris"]["notes"], "underlay intent")

        legacy = self.store.upsert(
            "bod-legacy-edge",
            {"name": "Before edge panels"},
            artifact=None,
            rack=None,
        )
        old = legacy["siteBod"]
        self.assertEqual(old["edgeNetwork"]["scope"], "")
        self.assertEqual(old["edgeNetwork"]["rackCount"], 0)
        self.assertEqual(old["edgeNetwork"]["notes"], "")
        self.assertEqual(old["netris"]["scope"], "")
        self.assertEqual(old["netris"]["deployment"], "")
        self.assertEqual(old["netris"]["controllerCount"], 0)

        rejected = self.store.upsert(
            "bod-edge-bad",
            {
                "name": "Bad choices",
                "edgeNetwork": {"scope": "maybe", "rackCount": "4"},
                "netris": {"deployment": "cluster", "controllerCount": True},
            },
            artifact=None,
            rack=None,
        )
        cleaned = rejected["siteBod"]
        self.assertEqual(cleaned["edgeNetwork"]["scope"], "")
        self.assertEqual(cleaned["edgeNetwork"]["rackCount"], 0)
        self.assertEqual(cleaned["netris"]["deployment"], "")
        self.assertEqual(cleaned["netris"]["controllerCount"], 0)

    def test_cooling_capability_persists_apart_from_rack_cooling(self) -> None:
        saved = self.store.upsert(
            "bod-cool-cap",
            {
                "name": "Cooling capability",
                "coolingCapability": "liquid/air",
                "coolingMode": "rdhx",
                "racks": {"cooling": "hybrid"},
            },
            artifact=None,
            rack=None,
        )
        site = saved["siteBod"]
        self.assertEqual(site["coolingCapability"], "liquid/air")
        self.assertEqual(site["coolingMode"], "rdhx")
        self.assertEqual(site["racks"]["cooling"], "hybrid")
        record_path = Path(self.tmp.name) / "site-bods" / "bod-cool-cap" / "record.json"
        on_disk = json.loads(record_path.read_text(encoding="utf-8"))
        self.assertEqual(on_disk["coolingCapability"], "liquid/air")
        self.assertEqual(on_disk["racks"]["cooling"], "hybrid")
        unknown = self.store.upsert(
            "bod-cool-unknown",
            {"name": "Unknown capability", "coolingCapability": "hybrid"},
            artifact=None,
            rack=None,
        )
        self.assertEqual(unknown["siteBod"]["coolingCapability"], "")

    def test_legacy_hgx_count_becomes_nodes(self) -> None:
        saved = self.store.upsert(
            "bod-legacy-b300",
            {
                "name": "Legacy",
                "siteCode": "YVR1",
                "gpuFamily": "B300",
                "gpuRail": "Rack Server / HGX",
                "suCount": 1,
                "coolingMode": "liquid",
                "eastWest": {"type": "InfiniBand", "leafCount": 1},
            },
            artifact=None,
            rack=None,
        )
        site = saved["siteBod"]
        self.assertEqual(site["gpuRail"], "HGX / NVL8 rack server")
        self.assertEqual(site["hgxNodeCount"], 72)
        self.assertEqual(site["gpuCount"], 576)
        self.assertFalse(site["gpuCountKept"])
        self.assertEqual(site["eastWestFabric"], "InfiniBand")
        self.assertEqual(site["racks"]["cooling"], "liquid")
        self.assertEqual(site["racks"]["gpu"]["quantity"], 0)

    def test_legacy_rack_scale_count_becomes_racks(self) -> None:
        saved = self.store.upsert(
            "bod-legacy-gb300",
            {
                "name": "Scale",
                "gpuFamily": "GB300",
                "gpuRail": "Rack Scale (NVL72)",
                "suCount": 1,
            },
            artifact=None,
            rack=None,
        )
        site = saved["siteBod"]
        self.assertEqual(site["gpuRail"], "Rack Scale / NVL72")
        self.assertEqual(site["nvl72RackCount"], 16)
        self.assertEqual(site["gpuCount"], 1152)
        self.assertEqual(site["hgxNodeCount"], 0)

    def test_undivided_gpu_count_stays_visible(self) -> None:
        saved = self.store.upsert(
            "bod-odd-gpu",
            {
                "name": "Odd",
                "gpuFamily": "B300",
                "gpuRail": "Rack Server / HGX",
                "gpuCount": 100,
                "suCount": 1,
            },
            artifact=None,
            rack=None,
        )
        site = saved["siteBod"]
        self.assertEqual(site["gpuCount"], 100)
        self.assertTrue(site["gpuCountKept"])
        self.assertIsNone(site["hgxNodeCount"])
        self.assertEqual([row["id"] for row in self.store.snapshot()["siteBods"]], ["bod-odd-gpu"])

    def test_explicit_empty_fabric_is_not_guessed(self) -> None:
        saved = self.store.upsert(
            "bod-fabric-blank",
            {
                "name": "Blank fabric",
                "eastWestFabric": "",
                "eastWest": {"notes": "was InfiniBand once"},
            },
            artifact=None,
            rack=None,
        )
        self.assertEqual(saved["siteBod"]["eastWestFabric"], "")

    def test_rdhx_record_opens_without_a_rack_cooling(self) -> None:
        saved = self.store.upsert(
            "bod-rdhx",
            {"name": "RDHX", "coolingMode": "rdhx", "gpuFamily": "H100", "suCount": 1},
            artifact=None,
            rack=None,
        )
        site = saved["siteBod"]
        self.assertEqual(site["racks"]["cooling"], "")
        self.assertEqual(site["hgxNodeCount"], 32)
        self.assertEqual(site["gpuCount"], 256)
        self.assertIn("bod-rdhx", [row["id"] for row in self.store.snapshot()["siteBods"]])

    def test_new_fields_persist_and_docx_bytes_stay(self) -> None:
        site_id = "bod-new-fields"
        self.store.upsert(
            site_id,
            {
                "name": "New",
                "gpuFamily": "B300",
                "hgxNodeCount": 72,
                "nvl72RackCount": 0,
                "gpuCountKept": False,
                "eastWestFabric": "RoCEv2",
                "racks": {
                    "gpu": {"quantity": 4, "standard": '19" rack'},
                    "cpu": {"quantity": 2, "standard": "OCP v3 rack"},
                    "storage": {"quantity": 1, "standard": '19" rack'},
                    "edge": {"quantity": 1, "standard": "OCP v3 rack"},
                    "demarc": {"quantity": 1, "standard": '19" rack'},
                    "cooling": "hybrid",
                },
                "artifactFileName": "keep.docx",
                "artifactBinaryBase64": base64.b64encode(DOCX).decode("ascii"),
            },
            artifact=base64.b64encode(DOCX).decode("ascii"),
            rack=None,
        )
        folder = Path(self.tmp.name) / "site-bods" / site_id
        self.assertEqual((folder / "artifact").read_bytes(), DOCX)
        record = json.loads((folder / "record.json").read_text(encoding="utf-8"))
        self.assertNotIn("artifactBinaryBase64", record)
        self.assertEqual(record["hgxNodeCount"], 72)
        self.assertEqual(record["gpuCount"], 576)
        self.assertEqual(record["gpuRail"], "HGX / NVL8 rack server")
        self.assertEqual(record["eastWestFabric"], "RoCEv2")
        self.assertEqual(record["racks"]["gpu"]["quantity"], 4)
        self.assertEqual(record["racks"]["gpu"]["standard"], '19" rack')
        self.assertEqual(record["racks"]["cooling"], "hybrid")
        self.assertEqual(record["racks"]["cpu"]["standard"], "OCP v3 rack")
        self.assertEqual(record["racks"]["gpu"]["cooling"], "")

    def test_rack_line_cooling_persists_apart_from_other_cooling(self) -> None:
        saved = self.store.upsert(
            "bod-line-cool",
            {
                "name": "Line cooling",
                "coolingCapability": "air",
                "coolingMode": "liquid",
                "racks": {
                    "cooling": "hybrid",
                    "gpu": {"quantity": 1, "standard": '19" rack', "cooling": "liquid"},
                    "cpu": {"quantity": 1, "standard": "OCP v3 rack", "cooling": "liquid/air"},
                    "storage": {"quantity": 1, "cooling": "air"},
                    "edge": {"quantity": 1, "cooling": "liquid"},
                    "demarc": {"quantity": 1, "cooling": "liquid/air"},
                },
            },
            artifact=None,
            rack=None,
        )
        site = saved["siteBod"]
        self.assertEqual(site["coolingCapability"], "air")
        self.assertEqual(site["coolingMode"], "liquid")
        self.assertEqual(site["racks"]["cooling"], "hybrid")
        self.assertEqual(site["racks"]["gpu"]["cooling"], "liquid")
        self.assertEqual(site["racks"]["cpu"]["cooling"], "liquid/air")
        self.assertEqual(site["racks"]["storage"]["cooling"], "air")
        self.assertEqual(site["racks"]["edge"]["cooling"], "liquid")
        self.assertEqual(site["racks"]["demarc"]["cooling"], "liquid/air")
        record_path = Path(self.tmp.name) / "site-bods" / "bod-line-cool" / "record.json"
        on_disk = json.loads(record_path.read_text(encoding="utf-8"))
        self.assertEqual(on_disk["racks"]["cpu"]["cooling"], "liquid/air")
        self.assertEqual(on_disk["coolingCapability"], "air")
        self.assertEqual(on_disk["racks"]["cooling"], "hybrid")
        unknown = self.store.upsert(
            "bod-line-cool-old",
            {"name": "Old lines", "racks": {"gpu": {"quantity": 2, "standard": '19" rack'}}},
            artifact=None,
            rack=None,
        )
        old = unknown["siteBod"]["racks"]
        self.assertEqual(old["gpu"]["cooling"], "")
        self.assertEqual(old["cpu"]["cooling"], "")
        self.assertEqual(old["storage"]["cooling"], "")
        self.assertEqual(old["edge"]["cooling"], "")
        self.assertEqual(old["demarc"]["cooling"], "")

    def test_rack_quantity_zero_and_na_both_persist(self) -> None:
        saved = self.store.upsert(
            "bod-qty",
            {
                "name": "Quantities",
                "racks": {
                    "gpu": {"quantity": 0, "standard": '19" rack'},
                    "cpu": {"quantity": "N/A"},
                    "storage": {"quantity": "n/a"},
                    "edge": {"quantity": 3},
                    "demarc": {},
                },
            },
            artifact=None,
            rack=None,
        )
        racks = saved["siteBod"]["racks"]
        self.assertEqual(racks["gpu"]["quantity"], 0)
        self.assertIsInstance(racks["gpu"]["quantity"], int)
        self.assertEqual(racks["cpu"]["quantity"], "N/A")
        self.assertEqual(racks["storage"]["quantity"], "N/A")
        self.assertEqual(racks["edge"]["quantity"], 3)
        self.assertEqual(racks["demarc"]["quantity"], 0)
        self.assertIsInstance(racks["demarc"]["quantity"], int)
        on_disk = json.loads(
            (Path(self.tmp.name) / "site-bods" / "bod-qty" / "record.json").read_text(
                encoding="utf-8"
            )
        )
        self.assertEqual(on_disk["racks"]["gpu"]["quantity"], 0)
        self.assertEqual(on_disk["racks"]["cpu"]["quantity"], "N/A")
        self.assertNotEqual(on_disk["racks"]["gpu"]["quantity"], on_disk["racks"]["cpu"]["quantity"])

    def test_network_rack_lines_persist_and_older_records_open_at_zero(self) -> None:
        saved = self.store.upsert(
            "bod-net-racks",
            {
                "name": "Network racks",
                "racks": {
                    "cooling": "air",
                    "eastWestNetwork": {
                        "quantity": 0,
                        "standard": '19" rack',
                        "cooling": "air",
                    },
                    "northSouthNetwork": {
                        "quantity": "N/A",
                        "standard": "OCP v3 rack",
                        "cooling": "liquid/air",
                    },
                },
            },
            artifact=None,
            rack=None,
        )
        racks = saved["siteBod"]["racks"]
        self.assertEqual(racks["eastWestNetwork"]["quantity"], 0)
        self.assertIsInstance(racks["eastWestNetwork"]["quantity"], int)
        self.assertEqual(racks["eastWestNetwork"]["standard"], '19" rack')
        self.assertEqual(racks["eastWestNetwork"]["cooling"], "air")
        self.assertEqual(racks["northSouthNetwork"]["quantity"], "N/A")
        self.assertEqual(racks["northSouthNetwork"]["standard"], "OCP v3 rack")
        self.assertEqual(racks["northSouthNetwork"]["cooling"], "liquid/air")
        on_disk = json.loads(
            (Path(self.tmp.name) / "site-bods" / "bod-net-racks" / "record.json").read_text(
                encoding="utf-8"
            )
        )
        self.assertEqual(on_disk["racks"]["eastWestNetwork"]["quantity"], 0)
        self.assertEqual(on_disk["racks"]["northSouthNetwork"]["quantity"], "N/A")
        self.assertEqual(on_disk["racks"]["northSouthNetwork"]["cooling"], "liquid/air")

        self.store.upsert(
            "bod-net-racks-old",
            {"name": "Older racks", "racks": {"gpu": {"quantity": 4}}},
            artifact=None,
            rack=None,
        )
        record_path = Path(self.tmp.name) / "site-bods" / "bod-net-racks-old" / "record.json"
        raw = json.loads(record_path.read_text(encoding="utf-8"))
        raw["racks"] = {"gpu": {"quantity": 4, "standard": '19" rack'}, "cooling": "hybrid"}
        record_path.write_text(json.dumps(raw), encoding="utf-8")
        opened = next(
            row for row in self.store.snapshot()["siteBods"] if row["id"] == "bod-net-racks-old"
        )
        self.assertEqual(opened["racks"]["gpu"]["quantity"], 4)
        self.assertEqual(opened["racks"]["eastWestNetwork"]["quantity"], 0)
        self.assertIsInstance(opened["racks"]["eastWestNetwork"]["quantity"], int)
        self.assertEqual(opened["racks"]["northSouthNetwork"]["quantity"], 0)
        self.assertIsInstance(opened["racks"]["northSouthNetwork"]["quantity"], int)
        self.assertEqual(opened["racks"]["eastWestNetwork"]["standard"], "")
        self.assertEqual(opened["racks"]["northSouthNetwork"]["cooling"], "")
        self.assertEqual(opened["racks"]["expansion"]["quantity"], 0)
        self.assertIs(opened["racks"]["expansion"]["notApplicable"], False)
        self.assertEqual(opened["racks"]["expansion"]["standard"], "")
        self.assertEqual(opened["racks"]["expansion"]["cooling"], "")
        details = {row["id"]: row["detail"] for row in canonical_failures(opened)}
        self.assertIn("East-West network", details["racks"])
        self.assertIn("Expansion", details["racks"])
        self.assertIn("North-South network", details["racks"])

    def test_subnet_vlan_groups_persist(self) -> None:
        saved = self.store.upsert(
            "bod-vlan",
            {
                "name": "Subnet",
                "subnetVlans": {
                    "frontEnd": [
                        {"subnet": "10.8.0.0/24", "vlan": "120"},
                        {"subnet": "10.8.1.0/24", "vlan": "121"},
                    ],
                    "storage": [{"subnet": "10.9.0.0/24", "vlan": "200"}],
                    "management": [
                        {"subnet": "", "vlan": ""},
                        {"subnet": "10.4.0.0/24", "vlan": "40"},
                    ],
                },
            },
            artifact=None,
            rack=None,
        )
        site = saved["siteBod"]
        plan = site["subnetVlans"]
        self.assertEqual(
            plan["frontEnd"],
            [
                {"notApplicable": False, "subnet": "10.8.0.0/24", "vlan": "120"},
                {"notApplicable": False, "subnet": "10.8.1.0/24", "vlan": "121"},
            ],
        )
        self.assertEqual(plan["services"], [{"notApplicable": False, "subnet": "", "vlan": ""}])
        self.assertEqual(
            plan["storage"],
            [{"notApplicable": False, "subnet": "10.9.0.0/24", "vlan": "200"}],
        )
        self.assertEqual(
            plan["backend"],
            [{"notApplicable": False, "subnet": "", "vlan": "", "role": ""}],
        )
        self.assertEqual(
            plan["management"],
            [
                {"notApplicable": False, "subnet": "", "vlan": ""},
                {"notApplicable": False, "subnet": "10.4.0.0/24", "vlan": "40"},
            ],
        )
        self.assertNotIn("ipSubnet", site)
        self.assertNotIn("vlan", site)
        on_disk = json.loads(
            (Path(self.tmp.name) / "site-bods" / "bod-vlan" / "record.json").read_text(
                encoding="utf-8"
            )
        )
        self.assertEqual(on_disk["subnetVlans"]["frontEnd"][1]["vlan"], "121")
        self.assertEqual(on_disk["subnetVlans"]["storage"][0]["subnet"], "10.9.0.0/24")
        self.assertNotIn("ipSubnet", on_disk)

    def test_legacy_subnet_pair_opens_on_front_end(self) -> None:
        saved = self.store.upsert(
            "bod-legacy-subnet",
            {"name": "Old pair", "ipSubnet": "10.1.0.0/24", "vlan": "40"},
            artifact=None,
            rack=None,
        )
        plan = saved["siteBod"]["subnetVlans"]
        self.assertEqual(
            plan["frontEnd"],
            [{"notApplicable": False, "subnet": "10.1.0.0/24", "vlan": "40"}],
        )
        self.assertEqual(plan["services"], [{"notApplicable": False, "subnet": "", "vlan": ""}])
        self.assertEqual(
            plan["backend"],
            [{"notApplicable": False, "subnet": "", "vlan": "", "role": ""}],
        )
        self.assertNotIn("ipSubnet", saved["siteBod"])
        self.assertNotIn("vlan", saved["siteBod"])

    def test_subnet_line_na_persists_and_passes(self) -> None:
        saved = self.store.upsert(
            "bod-subnet-na",
            {
                "name": "Subnet N/A",
                "status": "draft",
                "subnetVlans": {
                    "frontEnd": [{"notApplicable": True, "subnet": "10.1.0.0/24", "vlan": "1"}],
                    "services": [{"notApplicable": True}],
                    "storage": [{"subnet": "10.3.0.0/24", "vlan": "30"}],
                    "backend": [{"notApplicable": True}],
                    "management": [
                        {"notApplicable": True},
                        {"subnet": "10.5.0.0/24", "vlan": "50"},
                    ],
                },
            },
            artifact=None,
            rack=None,
        )
        plan = saved["siteBod"]["subnetVlans"]
        self.assertIs(plan["frontEnd"][0]["notApplicable"], True)
        self.assertEqual(plan["frontEnd"][0]["subnet"], "10.1.0.0/24")
        self.assertIs(plan["services"][0]["notApplicable"], True)
        self.assertEqual(plan["services"][0]["subnet"], "")
        self.assertIs(plan["storage"][0]["notApplicable"], False)
        self.assertEqual(plan["storage"][0]["vlan"], "30")
        self.assertIs(plan["backend"][0]["notApplicable"], True)
        self.assertEqual(plan["backend"][0]["role"], "")
        self.assertNotIn("role", plan["frontEnd"][0])
        self.assertIs(plan["management"][0]["notApplicable"], True)
        self.assertIs(plan["management"][1]["notApplicable"], False)
        on_disk = json.loads(
            (Path(self.tmp.name) / "site-bods" / "bod-subnet-na" / "record.json").read_text(
                encoding="utf-8"
            )
        )
        self.assertIs(on_disk["subnetVlans"]["backend"][0]["notApplicable"], True)
        self.assertEqual(on_disk["subnetVlans"]["frontEnd"][0]["subnet"], "10.1.0.0/24")

        all_na = {
            key: [{"notApplicable": True}]
            for key in ("frontEnd", "services", "storage", "backend", "management")
        }
        self.assertNotIn(
            "ip-subnet-vlan",
            {row["id"] for row in canonical_failures({"subnetVlans": all_na})},
        )
        still_required = canonical_failures(
            {
                "subnetVlans": {
                    "backend": [{"notApplicable": False, "subnet": "10.4.0.0/24", "vlan": "40"}],
                }
            }
        )
        backend_row = next(row for row in still_required if row["id"] == "ip-subnet-vlan")
        self.assertIn("Backend device must be iDRAC, PDU, or Switches.", backend_row["detail"])

    def test_transceivers_persist_and_older_records_open_empty(self) -> None:
        saved = self.store.upsert(
            "bod-xcvr",
            {
                "name": "Optics",
                "status": "draft",
                "transceivers": {
                    "northSouth": {"hostToLeaf": 12, "opticType": "MMF"},
                },
            },
            artifact=None,
            rack=None,
        )
        site = saved["siteBod"]
        self.assertEqual(site["status"], "draft")
        north = site["transceivers"]["northSouth"]
        self.assertEqual(north["hostToLeaf"], 12)
        self.assertIsNone(north["leafToSpine"])
        self.assertIsNone(north["spineToEdge"])
        self.assertEqual(north["opticType"], "MMF")
        self.assertIsNone(site["transceivers"]["eastWest"]["hostToLeaf"])
        self.assertIsNone(site["transceivers"]["eastWest"]["spineToSuperspine"])
        self.assertEqual(site["transceivers"]["eastWest"]["opticType"], "")
        self.assertIsNone(site["transceivers"]["management"]["switchToAggregation"])
        self.assertNotIn("opticType", site["transceivers"]["management"])
        on_disk = json.loads(
            (Path(self.tmp.name) / "site-bods" / "bod-xcvr" / "record.json").read_text(
                encoding="utf-8"
            )
        )
        self.assertEqual(on_disk["transceivers"]["northSouth"]["hostToLeaf"], 12)
        self.assertIsNone(on_disk["transceivers"]["northSouth"]["leafToSpine"])
        self.assertEqual(on_disk["transceivers"]["northSouth"]["opticType"], "MMF")
        details = {row["id"]: row["detail"] for row in canonical_failures(site)}
        self.assertIn("leaf to spine", details["transceivers"])
        self.assertIn("East-West optic type must be MMF or SMF.", details["transceivers"])
        self.assertNotEqual(details["transceivers"], "Nothing is entered in this section.")

        self.store.upsert(
            "bod-xcvr-old",
            {"name": "Older optics"},
            artifact=None,
            rack=None,
        )
        record_path = Path(self.tmp.name) / "site-bods" / "bod-xcvr-old" / "record.json"
        raw = json.loads(record_path.read_text(encoding="utf-8"))
        raw.pop("transceivers", None)
        record_path.write_text(json.dumps(raw), encoding="utf-8")
        opened = next(
            row for row in self.store.snapshot()["siteBods"] if row["id"] == "bod-xcvr-old"
        )
        self.assertIsNone(opened["transceivers"]["northSouth"]["hostToLeaf"])
        self.assertEqual(opened["transceivers"]["northSouth"]["opticType"], "")
        self.assertIsNone(opened["transceivers"]["eastWest"]["spineToSuperspine"])
        self.assertIsNone(opened["transceivers"]["management"]["switchToAggregation"])
        untouched = json.loads(record_path.read_text(encoding="utf-8"))
        self.assertNotIn("transceivers", untouched)
        opened_details = {row["id"]: row["detail"] for row in canonical_failures(opened)}
        self.assertEqual(opened_details["transceivers"], "Nothing is entered in this section.")

        invalid = next(
            row["detail"]
            for row in canonical_failures(
                {
                    "transceivers": {
                        "northSouth": {
                            "hostToLeaf": -1,
                            "leafToSpine": 1.5,
                            "spineToEdge": 2,
                            "opticType": "copper",
                        },
                        "eastWest": {
                            "hostToLeaf": 1,
                            "leafToSpine": 1,
                            "spineToSuperspine": 1,
                            "opticType": "SMF",
                        },
                        "management": {"switchToAggregation": 1},
                    }
                }
            )
            if row["id"] == "transceivers"
        )
        self.assertIn("North-South host to leaf quantity must be a whole number of at least 1.", invalid)
        self.assertIn("North-South leaf to spine quantity must be a whole number of at least 1.", invalid)
        self.assertIn("North-South optic type must be MMF or SMF.", invalid)

    def test_new_site_cdu_stays_empty(self) -> None:
        saved = self.store.upsert(
            "bod-cdu-empty",
            {"name": "No CDU", "cduTopology": ""},
            artifact=None,
            rack=None,
        )
        self.assertEqual(saved["siteBod"]["cduTopology"], "")
        on_disk = json.loads(
            (Path(self.tmp.name) / "site-bods" / "bod-cdu-empty" / "record.json").read_text(
                encoding="utf-8"
            )
        )
        self.assertEqual(on_disk["cduTopology"], "")
        kept = self.store.upsert(
            "bod-cdu-set",
            {"name": "CDU set", "cduTopology": "end-of-row"},
            artifact=None,
            rack=None,
        )
        self.assertEqual(kept["siteBod"]["cduTopology"], "end-of-row")

    def test_older_site_opens_with_cooling_fields_empty(self) -> None:
        saved = self.store.upsert(
            "bod-old-cool",
            {
                "name": "Older hall",
                "siteCode": "YVR1",
                "location": "Vancouver, Canada",
                "coolant": "PG25",
                "coolingMode": "liquid",
                "cduTopology": "end-of-row",
                "sla": "99.9% availability",
                "notes": "keep this brief",
                "powerBudgetMw": 12,
            },
            artifact=None,
            rack=None,
        )
        site = saved["siteBod"]
        self.assertEqual(site["name"], "Older hall")
        self.assertEqual(site["siteCode"], "YVR1")
        self.assertEqual(site["location"], "Vancouver, Canada")
        self.assertEqual(site["coolant"], "PG25")
        self.assertEqual(site["coolingMode"], "liquid")
        self.assertEqual(site["cduTopology"], "end-of-row")
        self.assertEqual(site["sla"], "99.9% availability")
        self.assertEqual(site["notes"], "keep this brief")
        self.assertEqual(site["powerBudgetMw"], 12)
        self.assertEqual(site["cduRedundancy"], "")
        self.assertIsNone(site["coolantInletC"])
        self.assertIsNone(site["coolantReturnMaxC"])
        self.assertEqual(site["cduConnectorValveType"], "")
        self.assertEqual(site["cduHoseLength"], "")
        self.assertEqual(site["cduHoseDiameter"], "")
        self.assertEqual(site["cduConnection"], "")
        self.assertEqual(site["inRackCduVendors"], "")
        self.assertEqual(site["endOfRowCduVendors"], "")
        self.assertEqual(site["rdhxVendor"], "")
        self.assertEqual(site["rdhxConnectorType"], "")
        self.assertEqual(site["rdhxLiquidFeed"], "")
        self.assertEqual(site["rdhxPowerFeed"], "")
        self.assertEqual(site["airInletTemperature"], "")
        self.assertEqual(site["airCfmRequirements"], "")
        self.assertEqual(site["coolingNotes"], "")
        on_disk = json.loads(
            (Path(self.tmp.name) / "site-bods" / "bod-old-cool" / "record.json").read_text(
                encoding="utf-8"
            )
        )
        self.assertEqual(on_disk["coolant"], "PG25")
        self.assertIsNone(on_disk["coolantInletC"])
        self.assertEqual(on_disk["inRackCduVendors"], "")
        self.assertEqual(on_disk["airCfmRequirements"], "")
        self.assertEqual(on_disk["coolingNotes"], "")

    def test_cooling_site_fields_round_trip(self) -> None:
        payload = {
            "name": "Cool hall",
            "siteCode": "COOL1",
            "coolingMode": "hybrid",
            "coolant": "PG25",
            "cduTopology": "in-rack",
            "cduRedundancy": "N+1",
            "coolantInletC": 25,
            "coolantReturnMaxC": 45,
            "cduConnectorValveType": "UQD",
            "cduHoseLength": "2 m",
            "cduHoseDiameter": "1 in",
            "cduConnection": "top",
            "inRackCduVendors": "Dell, Super Micro",
            "endOfRowCduVendors": "Vertiv",
            "rdhxVendor": "Motivair",
            "rdhxConnectorType": "FD83",
            "rdhxLiquidFeed": "bottom",
            "rdhxPowerFeed": "top",
            "airInletTemperature": "18-27",
            "airCfmRequirements": "12000 CFM",
            "coolingNotes": "Rear door only on the expansion row.",
        }
        saved = self.store.upsert("bod-cool", payload, artifact=None, rack=None)
        site = saved["siteBod"]
        for key, value in payload.items():
            self.assertEqual(site[key], value, key)
        self.assertEqual(site["coolantInletC"], 25)
        self.assertEqual(site["coolantReturnMaxC"], 45)
        edited = dict(payload)
        edited["inRackCduVendors"] = "Acme"
        edited["endOfRowCduVendors"] = "Other CDU"
        edited["rdhxVendor"] = "Other RDHX"
        edited["coolantInletC"] = 0
        edited["cduConnection"] = "BOTTOM"
        kept = self.store.upsert("bod-cool", edited, artifact=None, rack=None)
        self.assertEqual(kept["siteBod"]["inRackCduVendors"], "Acme")
        self.assertEqual(kept["siteBod"]["endOfRowCduVendors"], "Other CDU")
        self.assertEqual(kept["siteBod"]["rdhxVendor"], "Other RDHX")
        self.assertEqual(kept["siteBod"]["coolantInletC"], 0)
        self.assertEqual(kept["siteBod"]["cduConnection"], "bottom")
        self.assertEqual(kept["siteBod"]["airCfmRequirements"], "12000 CFM")
        self.assertEqual(kept["siteBod"]["coolant"], "PG25")
        again = self.store.snapshot()
        found = next(row for row in again["siteBods"] if row["id"] == "bod-cool")
        self.assertEqual(found["cduHoseLength"], "2 m")
        self.assertEqual(found["rdhxLiquidFeed"], "bottom")
        self.assertEqual(found["airInletTemperature"], "18-27")
        self.assertEqual(found["coolingNotes"], "Rear door only on the expansion row.")

    def test_gpu_count_requires_known_family(self) -> None:
        base = {
            "siteCode": "YVR",
            "location": "YVR",
            "gpuFamily": "Other",
            "gpuRail": "HGX / NVL8 rack server",
            "powerBudgetMw": 1,
            "sla": "99.9%",
            "suCount": 1,
            "suBaselineOverride": "custom",
            "gpuCount": 64,
            "coolingMode": "air",
            "cduTopology": "",
            "northSouth": {"leafCount": 1},
            "eastWest": {"leafCount": 1},
            "management": {"leafCount": 1},
        }
        details = {row["id"]: row["detail"] for row in canonical_failures(base)}
        self.assertIn("H100", details["gpu-family"])
        self.assertIn("Vera Rubin", details["gpu-family"])
        matched = dict(base)
        matched["gpuFamily"] = "B300"
        matched_detail = {row["id"]: row["detail"] for row in canonical_failures(matched)}[
            "gpu-family"
        ]
        self.assertNotIn("must match HGX", matched_detail)
        self.assertNotIn("Enter Node counts", matched_detail)
        missing = dict(matched)
        missing["gpuCount"] = 0
        missing_details = {row["id"]: row["detail"] for row in canonical_failures(missing)}
        self.assertIn(
            "Enter Node counts for HGX or NVL72.",
            missing_details["gpu-family"],
        )

    def test_empty_cdu_blocks_approval_until_filled(self) -> None:
        with self.assertRaises(SiteBodError) as ctx:
            self.store.upsert(
                "bod-cdu-blank",
                self._approved(cduTopology=""),
                artifact=None,
                rack=None,
            )
        self.assertEqual(str(ctx.exception), "approval_blocked_by_validation")
        self.assertFalse((Path(self.tmp.name) / "site-bods" / "bod-cdu-blank").exists())

        air_empty = self._approved(
            status="draft",
            coolingMode="air",
            cduTopology="",
            coolant="",
            cduRedundancy="",
            coolantInletC=None,
            coolantReturnMaxC=None,
            cduConnectorValveType="",
            cduHoseLength="",
            cduHoseDiameter="",
            cduConnection="",
            inRackCduVendors="",
            endOfRowCduVendors="",
            rdhxVendor="",
            rdhxConnectorType="",
            rdhxLiquidFeed="",
            rdhxPowerFeed="",
        )
        self.assertNotIn("cooling", {row["id"] for row in canonical_failures(air_empty)})

        air_missing = self._approved(
            status="draft",
            coolingMode="air",
            cduTopology="",
            coolant="",
            rdhxVendor="",
            airInletTemperature="",
            airCfmRequirements="",
        )
        air_missing_details = {row["id"]: row["detail"] for row in canonical_failures(air_missing)}
        self.assertIn("Air inlet temperature is required.", air_missing_details["cooling"])
        self.assertNotIn("CFM", air_missing_details["cooling"])
        self.assertNotIn("CDU", air_missing_details["cooling"])
        self.assertNotIn("Coolant", air_missing_details["cooling"])
        self.assertNotIn("RDHX", air_missing_details["cooling"])

        air_none = self._approved(
            status="draft",
            coolingMode="air",
            cduTopology="none (air-only)",
            coolant="",
        )
        self.assertNotIn("cooling", {row["id"] for row in canonical_failures(air_none)})

        for mode in ("liquid", "hybrid", "rdhx"):
            still_liquid = self._approved(status="draft", coolingMode=mode, cduTopology="")
            mode_details = {row["id"]: row["detail"] for row in canonical_failures(still_liquid)}
            self.assertIn("CDU", mode_details["cooling"])

        liquid_none = self._approved(
            status="draft",
            coolingMode="liquid",
            cduTopology="none (air-only)",
        )
        none_details = {row["id"]: row["detail"] for row in canonical_failures(liquid_none)}
        self.assertIn("liquid", none_details["cooling"])

        air_blank_cfm = self._approved(
            status="draft",
            coolingMode="air",
            cduTopology="",
            coolant="",
            cduRedundancy="",
            coolantInletC=None,
            coolantReturnMaxC=None,
            cduConnectorValveType="",
            cduHoseLength="",
            cduHoseDiameter="",
            cduConnection="",
            inRackCduVendors="",
            endOfRowCduVendors="",
            rdhxVendor="",
            rdhxConnectorType="",
            rdhxLiquidFeed="",
            rdhxPowerFeed="",
            airInletTemperature="18-27 C",
            airCfmRequirements="",
        )
        self.assertNotIn("cooling", {row["id"] for row in canonical_failures(air_blank_cfm)})
        saved_blank = self.store.upsert(
            "bod-cfm-blank",
            {**air_blank_cfm, "status": "approved"},
            artifact=None,
            rack=None,
        )
        self.assertEqual(saved_blank["siteBod"]["status"], "approved")
        self.assertEqual(saved_blank["siteBod"]["airCfmRequirements"], "")
        self.assertEqual(saved_blank["siteBod"]["airInletTemperature"], "18-27 C")

        saved = self.store.upsert(
            "bod-cdu-ok",
            self._approved(cduTopology="end-of-row"),
            artifact=None,
            rack=None,
        )
        self.assertEqual(saved["siteBod"]["cduTopology"], "end-of-row")
        self.assertEqual(saved["siteBod"]["status"], "approved")

    def test_na_roles_and_softgates_persist_and_pass(self) -> None:
        saved = self.store.upsert(
            "bod-na",
            {
                "name": "Optional parts",
                "status": "draft",
                "transceivers": {
                    "northSouth": {"notApplicable": True},
                    "eastWest": {
                        "notApplicable": False,
                        "hostToLeaf": 2,
                        "leafToSpine": 2,
                        "spineToSuperspine": 2,
                        "opticType": "SMF",
                    },
                    "management": {"switchToAggregation": 1},
                },
                "subnetVlans": {
                    "backend": [
                        {"subnet": "10.4.0.0/24", "vlan": "40", "role": "iDRAC"},
                        {"subnet": "10.4.1.0/24", "vlan": "41", "role": "PDU"},
                    ],
                },
                "cpu": {"notApplicable": True, "nodeCount": 9, "vendor": "Kept"},
                "storage": {"notApplicable": True, "capacityPb": 3, "vendor": "Kept"},
                "netris": {
                    "scope": "In scope",
                    "version": "4.1",
                    "deployment": "HA cluster",
                    "controllerCount": 2,
                    "softgateCount": 0,
                    "placement": "edge rack",
                },
                "racks": {
                    "gpu": {"notApplicable": True, "quantity": 4, "standard": '19" rack'},
                    "cooling": "liquid",
                },
            },
            artifact=None,
            rack=None,
        )
        site = saved["siteBod"]
        self.assertIs(site["transceivers"]["northSouth"]["notApplicable"], True)
        self.assertIsNone(site["transceivers"]["northSouth"]["hostToLeaf"])
        self.assertIs(site["transceivers"]["eastWest"]["notApplicable"], False)
        self.assertEqual(site["transceivers"]["eastWest"]["opticType"], "SMF")
        self.assertIs(site["cpu"]["notApplicable"], True)
        self.assertEqual(site["cpu"]["vendor"], "Kept")
        self.assertEqual(site["cpu"]["nodeCount"], 9)
        self.assertIs(site["storage"]["notApplicable"], True)
        self.assertEqual(site["storage"]["capacityPb"], 3)
        self.assertEqual(site["netris"]["softgateCount"], 0)
        self.assertEqual(site["netris"]["placement"], "edge rack")
        self.assertIs(site["racks"]["gpu"]["notApplicable"], True)
        self.assertEqual(site["racks"]["gpu"]["quantity"], 4)
        self.assertIs(site["racks"]["cpu"]["notApplicable"], False)
        backend = site["subnetVlans"]["backend"]
        self.assertEqual(backend[0]["role"], "iDRAC")
        self.assertEqual(backend[1]["role"], "PDU")
        self.assertNotIn("role", site["subnetVlans"]["frontEnd"][0])
        on_disk = json.loads(
            (Path(self.tmp.name) / "site-bods" / "bod-na" / "record.json").read_text(
                encoding="utf-8"
            )
        )
        self.assertEqual(on_disk["netris"]["softgateCount"], 0)
        self.assertEqual(on_disk["netris"]["placement"], "edge rack")
        self.assertIs(on_disk["cpu"]["notApplicable"], True)
        self.assertEqual(on_disk["subnetVlans"]["backend"][1]["role"], "PDU")

        details = {row["id"]: row["detail"] for row in canonical_failures(site)}
        self.assertNotIn("transceivers", details)
        self.assertNotIn("cpu-storage", details)
        self.assertNotIn("netris", details)
        self.assertNotIn("North-South", details.get("transceivers", ""))
        self.assertIn("CPU rack", details["racks"])
        self.assertNotIn("GPU rack", details["racks"])

        both_na = canonical_failures(
            {
                "transceivers": {
                    "northSouth": {"notApplicable": True},
                    "eastWest": {"notApplicable": True},
                    "management": {"switchToAggregation": 3},
                }
            }
        )
        self.assertNotIn("transceivers", {row["id"] for row in both_na})

        missing_role = canonical_failures(
            {
                "subnetVlans": {
                    "backend": [{"subnet": "10.9.0.0/24", "vlan": "9"}],
                }
            }
        )
        role_row = next(row for row in missing_role if row["id"] == "ip-subnet-vlan")
        self.assertIn("Backend device must be iDRAC, PDU, or Switches.", role_row["detail"])

        bad_softgate = canonical_failures(
            {
                "netris": {
                    "scope": "In scope",
                    "version": "4.1",
                    "deployment": "HA cluster",
                    "controllerCount": 1,
                    "softgateCount": -1,
                    "placement": "edge rack",
                }
            }
        )
        softgate_row = next(row for row in bad_softgate if row["id"] == "netris")
        self.assertIn("whole number of 0 or more", softgate_row["detail"])

        self.store.upsert(
            "bod-na-old",
            {"name": "Older optional"},
            artifact=None,
            rack=None,
        )
        record_path = Path(self.tmp.name) / "site-bods" / "bod-na-old" / "record.json"
        raw = json.loads(record_path.read_text(encoding="utf-8"))
        raw.pop("netris", None)
        raw.pop("transceivers", None)
        raw["cpu"] = {"nodeCount": 1}
        raw["storage"] = {"nodeCount": 1}
        raw["racks"] = {"gpu": {"quantity": 1}}
        raw["subnetVlans"] = {"backend": [{"subnet": "10.1.1.0/24", "vlan": "11"}]}
        record_path.write_text(json.dumps(raw), encoding="utf-8")
        opened = next(row for row in self.store.snapshot()["siteBods"] if row["id"] == "bod-na-old")
        self.assertIs(opened["cpu"]["notApplicable"], False)
        self.assertIs(opened["storage"]["notApplicable"], False)
        self.assertIs(opened["transceivers"]["northSouth"]["notApplicable"], False)
        self.assertIs(opened["transceivers"]["eastWest"]["notApplicable"], False)
        self.assertIsNone(opened["netris"]["softgateCount"])
        self.assertEqual(opened["netris"]["placement"], "")
        self.assertIs(opened["racks"]["gpu"]["notApplicable"], False)
        self.assertEqual(opened["subnetVlans"]["backend"][0]["role"], "")
        self.assertEqual(
            opened["subnetVlans"]["frontEnd"],
            [{"notApplicable": False, "subnet": "", "vlan": ""}],
        )

    def test_each_section_is_its_own_line(self) -> None:
        rows = canonical_failures({})
        self.assertEqual(
            [row["rule"] for row in rows],
            [
                "Site Information",
                "Site Project Name",
                "Project Scope",
                "Project documentation",
                "GPU Family",
                "Network switches",
                "Transceivers",
                "IP Subnet and VLAN",
                "CPU & storage",
                "Edge Network",
                "Netris",
                "Racks",
                "Cooling - Site Implementation",
            ],
        )
        self.assertTrue(all(row["detail"] == "Nothing is entered in this section." for row in rows))
        self.assertEqual(canonical_failures(self._approved(status="draft")), [])
        missing_preparer = canonical_failures(
            {"templateId": "tmpl-canonical", "name": "Hall A", "preparedBy": ""}
        )
        preparer_row = next(row for row in missing_preparer if row["id"] == "site-project-name")
        self.assertEqual(preparer_row["detail"], "Prepared by is required.")

        scope = canonical_failures(
            {
                "projectType": "New",
                "projectDetail": "Hall",
            }
        )
        scope_row = next(row for row in scope if row["id"] == "project-scope")
        self.assertIn("Target use", scope_row["detail"])

    def _files(self, root: Path) -> dict[str, bytes]:
        found: dict[str, bytes] = {}
        for path in root.rglob("*"):
            if path.is_symlink() or not path.is_file():
                continue
            found[str(path.relative_to(root))] = path.read_bytes()
        return found

    def _assert_outside_unchanged(self, before: dict[str, bytes], after: dict[str, bytes], site_id: str) -> None:
        prefix = f"site-bods/{site_id}/"
        for key, data in before.items():
            if key.startswith(prefix):
                continue
            self.assertIn(key, after, key)
            self.assertEqual(after[key], data, key)
        for key in after:
            if key.startswith(prefix):
                continue
            self.assertIn(key, before, key)

    def _assert_name_absent(self, folder: Path, old: str) -> None:
        needle = old.encode("utf-8")
        for path in folder.rglob("*"):
            self.assertNotIn(needle, str(path.relative_to(folder)).encode("utf-8"))
            if path.is_file() and not path.is_symlink():
                self.assertNotIn(needle, path.read_bytes(), str(path))

    def test_rename_clears_stored_name_and_leaves_other_data(self) -> None:
        old = "Cedar Ridge BoD"
        new = "Northwind Platform"
        site_id = "bod-rename1"
        other_id = "bod-other1"
        docx = io.BytesIO()
        with zipfile.ZipFile(docx, "w") as archive:
            archive.writestr(
                "word/document.xml",
                '<?xml version="1.0"?><w:document><w:t>Project Cedar Ridge BoD</w:t>'
                "<w:t>Cedar &amp; Ridge stays</w:t></w:document>",
            )
            archive.writestr("word/Cedar_Ridge_BoD-note.xml", "<note>Cedar Ridge BoD</note>")
        artifact = docx.getvalue()
        self.store.upsert(
            site_id,
            {
                "id": site_id,
                "name": old,
                "siteCode": "CRB",
                "notes": f"Brief for {old}",
                "artifactFileName": f"{old}-basis-of-design.docx",
                "artifactMimeType": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                "artifactBody": f"# {old}\n",
                "artifactBinaryBase64": base64.b64encode(artifact).decode("ascii"),
            },
            artifact=base64.b64encode(artifact).decode("ascii"),
            rack={"id": f"rack-{site_id}", "siteBodId": site_id, "siteLabel": old, "cells": {}},
        )
        self.store.upsert(
            other_id,
            {
                "id": other_id,
                "name": "Other Harbor",
                "notes": f"Leave {old} in this other site",
                "artifactBinaryBase64": "",
            },
            artifact="",
            rack=None,
        )
        folder = Path(self.tmp.name) / "site-bods" / site_id
        report_name = "Cedar_Ridge_BoD-distribution-report.html"
        (folder / report_name).write_text(
            f"<h1>{old}</h1><p>File {report_name}</p>",
            encoding="utf-8",
        )
        saved_docx = folder / "Cedar_Ridge_BoD-basis-of-design.docx"
        saved_docx.write_bytes(artifact)
        nested = folder / old
        nested.mkdir()
        (nested / "note.txt").write_text(f"copy of {old}\n", encoding="utf-8")
        data_root = Path(self.tmp.name)
        (data_root / "keep-me.txt").write_text(f"do not delete {old}\n", encoding="utf-8")
        (data_root / "equipment-catalog.json").write_text(
            json.dumps({"items": [], "note": old}) + "\n",
            encoding="utf-8",
        )
        before = self._files(data_root)

        saved = self.store.rename(site_id, f"  {new}  ")

        after = self._files(data_root)
        self._assert_outside_unchanged(before, after, site_id)
        self._assert_name_absent(folder, old)
        self._assert_name_absent(folder, "Cedar_Ridge_BoD")
        self.assertEqual(saved["siteBod"]["name"], new)
        self.assertEqual(saved["siteBod"]["id"], site_id)
        self.assertEqual(saved["siteBod"]["siteCode"], "CRB")
        self.assertEqual(saved["siteBod"]["notes"], f"Brief for {new}")
        self.assertEqual(saved["siteBod"]["artifactFileName"], f"{new}-basis-of-design.docx")
        self.assertEqual(saved["siteBod"]["artifactBody"], f"# {new}\n")
        self.assertEqual(saved["rackMatrix"]["siteLabel"], new)
        self.assertEqual(saved["rackMatrix"]["siteBodId"], site_id)
        record = json.loads((folder / "record.json").read_text(encoding="utf-8"))
        self.assertEqual(record["name"], new)
        self.assertNotIn(old, json.dumps(record))
        renamed_report = folder / "Northwind_Platform-distribution-report.html"
        self.assertTrue(renamed_report.is_file())
        self.assertFalse((folder / report_name).exists())
        self.assertIn(new, renamed_report.read_text(encoding="utf-8"))
        renamed_docx = folder / "Northwind_Platform-basis-of-design.docx"
        self.assertTrue(renamed_docx.is_file())
        self.assertFalse(saved_docx.exists())
        with zipfile.ZipFile(renamed_docx) as archive:
            xml = archive.read("word/document.xml").decode("utf-8")
            self.assertIn(new, xml)
            self.assertNotIn(old, xml)
            names = archive.namelist()
        self.assertTrue(any(name.startswith("word/Northwind_Platform-note") for name in names))
        self.assertFalse((folder / old).exists())
        self.assertTrue((folder / new / "note.txt").is_file())
        self.assertIn(new, (folder / new / "note.txt").read_text(encoding="utf-8"))
        other = json.loads((data_root / "site-bods" / other_id / "record.json").read_text(encoding="utf-8"))
        self.assertIn(old, other["notes"])
        self.assertEqual((data_root / "keep-me.txt").read_text(encoding="utf-8"), f"do not delete {old}\n")
        index = json.loads((data_root / "site-bods" / "index.json").read_text(encoding="utf-8"))
        self.assertEqual(index["ids"], [site_id, other_id])

    def test_rename_without_generated_files(self) -> None:
        site_id = "bod-rename-empty"
        self.store.upsert(
            site_id,
            {"id": site_id, "name": "Amber Field", "siteCode": "AMB", "artifactBinaryBase64": ""},
            artifact="",
            rack=None,
        )
        folder = Path(self.tmp.name) / "site-bods" / site_id
        self.assertEqual(sorted(path.name for path in folder.iterdir()), ["record.json"])
        data_root = Path(self.tmp.name)
        (data_root / "keep-me.txt").write_text("leave this\n", encoding="utf-8")
        before = self._files(data_root)
        saved = self.store.rename(site_id, "Northwind Platform")
        after = self._files(data_root)
        self._assert_outside_unchanged(before, after, site_id)
        self.assertEqual(sorted(path.name for path in folder.iterdir()), ["record.json"])
        self.assertFalse((folder / "artifact").exists())
        self.assertEqual(saved["siteBod"]["name"], "Northwind Platform")
        self.assertEqual(saved["siteBod"]["siteCode"], "AMB")
        self.assertIsNone(saved["rackMatrix"])
        self._assert_name_absent(folder, "Amber Field")
        with self.assertRaises(SiteBodError) as blank:
            self.store.rename(site_id, "   ")
        self.assertEqual(str(blank.exception), "name_required")
        self.assertEqual(
            json.loads((folder / "record.json").read_text(encoding="utf-8"))["name"],
            "Northwind Platform",
        )
        with self.assertRaises(SiteBodError) as missing:
            self.store.rename("bod-missing", "Somewhere Else")
        self.assertEqual(missing.exception.status, 404)
        self.assertTrue((data_root / "keep-me.txt").is_file())

    def test_rename_documents_follow_the_project_name(self) -> None:
        old = "SEA1 - C11 Build - SLC32"
        new = "SEA1-Lab"
        site_id = "bod-sea1"
        other_id = "bod-sea-other"
        docx = io.BytesIO()
        with zipfile.ZipFile(docx, "w") as archive:
            archive.writestr(
                "word/document.xml",
                f'<?xml version="1.0"?><w:t>Project {old}</w:t><w:t>Site code SEA1</w:t>',
            )
        payload = docx.getvalue()
        self.store.upsert(
            site_id,
            {
                "id": site_id,
                "name": old,
                "siteCode": "SEA1",
                "notes": f"Brief for {old}",
                "artifactFileName": "SEA1-basis-of-design.docx",
                "artifactBody": "",
                "artifactBinaryBase64": base64.b64encode(payload).decode("ascii"),
            },
            artifact=base64.b64encode(payload).decode("ascii"),
            rack=None,
        )
        self.store.upsert(
            other_id,
            {
                "id": other_id,
                "name": "Harbor Keep",
                "siteCode": "HBR",
                "notes": f"Leave {old} here",
                "artifactFileName": "SEA1-basis-of-design.docx",
                "artifactBinaryBase64": "",
            },
            artifact="",
            rack=None,
        )
        folder = Path(self.tmp.name) / "site-bods" / site_id
        (folder / "SEA1-basis-of-design.docx").write_bytes(payload)
        (folder / "SEA1-distribution-report.html").write_text(
            f"<h1>{old}</h1><p>SEA1-distribution-report.html</p><p>Site code SEA1</p>\n",
            encoding="utf-8",
        )
        (folder / "SEA1-facility-package.md").write_text(
            f"# Facility\n\n{old}\n\nSEA1-facility-package.md\n",
            encoding="utf-8",
        )
        (folder / "SEA1-site-bod.json").write_text(
            json.dumps({"name": old, "file": "SEA1-site-bod.json"}) + "\n",
            encoding="utf-8",
        )
        (folder / "readme.txt").write_text(f"notes about {old}\n", encoding="utf-8")
        data_root = Path(self.tmp.name)
        (data_root / "keep-me.txt").write_text(f"do not delete {old}\n", encoding="utf-8")
        before = self._files(data_root)

        saved = self.store.rename(site_id, new)

        after = self._files(data_root)
        self._assert_outside_unchanged(before, after, site_id)
        self._assert_name_absent(folder, old)
        self._assert_name_absent(folder, "SEA1_-_C11_Build_-_SLC32")
        self.assertEqual(saved["siteBod"]["name"], new)
        self.assertEqual(saved["siteBod"]["siteCode"], "SEA1")
        self.assertEqual(saved["siteBod"]["artifactFileName"], "SEA1-Lab-basis-of-design.docx")
        self.assertEqual(saved["siteBod"]["notes"], f"Brief for {new}")
        word = folder / "SEA1-Lab-basis-of-design.docx"
        report = folder / "SEA1-Lab-distribution-report.html"
        package = folder / "SEA1-Lab-facility-package.md"
        exported = folder / "SEA1-Lab-site-bod.json"
        self.assertTrue(word.is_file())
        self.assertTrue(report.is_file())
        self.assertTrue(package.is_file())
        self.assertTrue(exported.is_file())
        self.assertFalse((folder / "SEA1-basis-of-design.docx").exists())
        self.assertFalse((folder / "SEA1-distribution-report.html").exists())
        self.assertFalse((folder / "SEA1-facility-package.md").exists())
        self.assertFalse((folder / "SEA1-site-bod.json").exists())
        with zipfile.ZipFile(word) as archive:
            xml = archive.read("word/document.xml").decode("utf-8")
        self.assertIn(f"Project {new}", xml)
        self.assertIn("Site code SEA1", xml)
        self.assertNotIn(old, xml)
        report_text = report.read_text(encoding="utf-8")
        self.assertIn(new, report_text)
        self.assertIn("SEA1-Lab-distribution-report.html", report_text)
        self.assertIn("Site code SEA1", report_text)
        self.assertNotIn(old, report_text)
        self.assertIn(new, package.read_text(encoding="utf-8"))
        self.assertEqual((folder / "readme.txt").read_text(encoding="utf-8"), f"notes about {new}\n")
        with zipfile.ZipFile(io.BytesIO((folder / "artifact").read_bytes())) as archive:
            stored = archive.read("word/document.xml").decode("utf-8")
        self.assertIn(new, stored)
        self.assertNotIn(old, stored)
        other = json.loads((data_root / "site-bods" / other_id / "record.json").read_text(encoding="utf-8"))
        self.assertEqual(other["notes"], f"Leave {old} here")
        self.assertEqual(other["artifactFileName"], "SEA1-basis-of-design.docx")
        self.assertEqual((data_root / "keep-me.txt").read_text(encoding="utf-8"), f"do not delete {old}\n")

    def test_rename_same_name_does_not_rewrite(self) -> None:
        site_id = "bod-rename-same"
        self.store.upsert(
            site_id,
            {"id": site_id, "name": "Amber Field", "artifactBinaryBase64": ""},
            artifact="",
            rack=None,
        )
        record_path = Path(self.tmp.name) / "site-bods" / site_id / "record.json"
        before = record_path.read_bytes()
        saved = self.store.rename(site_id, "Amber Field")
        self.assertEqual(saved["siteBod"]["name"], "Amber Field")
        self.assertEqual(record_path.read_bytes(), before)


class ApiTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        os.environ["BOD_AUTH_USERNAME"] = "tester"
        os.environ["BOD_AUTH_PASSWORD_HASH"] = auth.format_password_hash(
            "tester-secret",
            salt=b"testsalt-value!!",
            n=1024,
        )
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
        self.cookie = self._login_cookie()

    def tearDown(self) -> None:
        self.httpd.shutdown()
        self.httpd.server_close()
        self.tmp.cleanup()

    def _login_cookie(self) -> str:
        req = urllib.request.Request(
            self.base + "/api/login",
            data=json.dumps({"username": "tester", "password": "tester-secret"}).encode(),
            method="POST",
            headers={"Content-Type": "application/json"},
        )
        with urllib.request.urlopen(req) as res:
            header = res.headers.get("Set-Cookie") or ""
        self.assertTrue(header.startswith("bod_session="))
        self.assertIn("HttpOnly", header)
        return header.split(";", 1)[0]

    def _open(
        self,
        url: str,
        *,
        data: bytes | None = None,
        method: str | None = None,
        headers: dict[str, str] | None = None,
    ):
        hdrs = {"Cookie": self.cookie}
        if headers:
            hdrs.update(headers)
        return urllib.request.urlopen(urllib.request.Request(url, data=data, method=method, headers=hdrs))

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
        with self._open(
            self.base + "/api/site-bods/bod-http1",
            data=body,
            method="PUT",
            headers={"Content-Type": "application/json"},
        ) as res:
            saved = json.loads(res.read().decode("utf-8"))
        self.assertEqual(saved["siteBod"]["artifactBinaryBase64"], base64.b64encode(raw).decode("ascii"))
        with self._open(self.base + "/api/site-bods/bod-http1/artifact") as res:
            downloaded = res.read()
            disposition = res.headers["Content-Disposition"]
        self.assertEqual(downloaded, raw)
        self.assertIn("round.docx", disposition)
        record = (Path(self.tmp.name) / "site-bods" / "bod-http1" / "record.json").read_text(encoding="utf-8")
        self.assertNotIn("artifactBinaryBase64", record)
        self.assertNotIn(base64.b64encode(raw).decode("ascii"), record)

    def test_ping_still_works(self) -> None:
        with self._open(
            self.base + "/api/ping",
            data=b'{"sessionId":"abc"}',
            method="POST",
            headers={"Content-Type": "application/json"},
        ) as res:
            payload = json.loads(res.read().decode("utf-8"))
        self.assertTrue(payload["ok"])
        self.assertEqual(payload["sessionId"], "abc")

    def test_bad_id_rejected(self) -> None:
        with self.assertRaises(urllib.error.HTTPError) as ctx:
            self._open(
                self.base + "/api/site-bods/migrate",
                data=b'{"siteBod":{"name":"nope"}}',
                method="PUT",
                headers={"Content-Type": "application/json"},
            )
        self.assertEqual(ctx.exception.code, 400)

    def test_rename_route(self) -> None:
        site_id = "bod-http-rename"
        body = json.dumps(
            {
                "siteBod": {
                    "id": site_id,
                    "name": "Cedar Ridge BoD",
                    "siteCode": "CRB",
                    "notes": "Brief for Cedar Ridge BoD",
                    "artifactFileName": "Cedar_Ridge_BoD-basis-of-design.docx",
                    "artifactBinaryBase64": "",
                }
            }
        ).encode("utf-8")
        with self._open(
            self.base + f"/api/site-bods/{site_id}",
            data=body,
            method="PUT",
            headers={"Content-Type": "application/json"},
        ) as res:
            self.assertEqual(res.status, 200)
        renamed = json.dumps({"name": "Northwind Platform"}).encode("utf-8")
        with self._open(
            self.base + f"/api/site-bods/{site_id}/rename",
            data=renamed,
            method="POST",
            headers={"Content-Type": "application/json"},
        ) as res:
            saved = json.loads(res.read().decode("utf-8"))
        self.assertEqual(saved["siteBod"]["name"], "Northwind Platform")
        self.assertEqual(saved["siteBod"]["notes"], "Brief for Northwind Platform")
        self.assertEqual(saved["siteBod"]["artifactFileName"], "Northwind_Platform-basis-of-design.docx")
        record = (Path(self.tmp.name) / "site-bods" / site_id / "record.json").read_text(encoding="utf-8")
        self.assertNotIn("Cedar Ridge BoD", record)
        self.assertNotIn("Cedar_Ridge_BoD", record)
        self.assertIn("Northwind Platform", record)

    def test_put_stores_signed_in_username(self) -> None:
        secret = "do-not-store-this-password"
        site_id = "bod-login-user"
        body = json.dumps(
            {
                "siteBod": {
                    "id": site_id,
                    "name": "Login stamp",
                    "siteCode": "LGN",
                    "loginUser": "drew",
                    "password": secret,
                }
            }
        ).encode("utf-8")
        with self._open(
            self.base + f"/api/site-bods/{site_id}",
            data=body,
            method="PUT",
            headers={"Content-Type": "application/json"},
        ) as res:
            saved = json.loads(res.read().decode("utf-8"))
        self.assertEqual(saved["siteBod"]["loginUser"], "tester")
        self.assertNotIn("password", saved["siteBod"])
        record_path = Path(self.tmp.name) / "site-bods" / site_id / "record.json"
        raw = record_path.read_text(encoding="utf-8")
        stored = json.loads(raw)
        self.assertEqual(stored["loginUser"], "tester")
        self.assertNotIn(secret, raw)
        self.assertNotIn("drew", raw)
        self.assertNotIn("password", stored)

        with self._open(
            self.base + f"/api/site-bods/{site_id}/rename",
            data=json.dumps({"name": "Login stamp renamed"}).encode("utf-8"),
            method="POST",
            headers={"Content-Type": "application/json"},
        ) as res:
            renamed = json.loads(res.read().decode("utf-8"))
        self.assertEqual(renamed["siteBod"]["name"], "Login stamp renamed")
        self.assertEqual(renamed["siteBod"]["loginUser"], "tester")

        os.environ["BOD_AUTH_USERNAME_2"] = "tpm"
        os.environ["BOD_AUTH_PASSWORD_HASH_2"] = auth.format_password_hash(
            "tpm-secret",
            salt=b"testsalt-value!!",
            n=1024,
        )
        login = urllib.request.Request(
            self.base + "/api/login",
            data=json.dumps({"username": "tpm", "password": "tpm-secret"}).encode(),
            method="POST",
            headers={"Content-Type": "application/json"},
        )
        with urllib.request.urlopen(login) as res:
            cookie = (res.headers.get("Set-Cookie") or "").split(";", 1)[0]
        edit = json.dumps(
            {
                "siteBod": {
                    "id": site_id,
                    "name": "Login stamp renamed",
                    "siteCode": "LGN",
                    "loginUser": "drew",
                    "password": secret,
                }
            }
        ).encode("utf-8")
        request = urllib.request.Request(
            self.base + f"/api/site-bods/{site_id}",
            data=edit,
            method="PUT",
            headers={"Cookie": cookie, "Content-Type": "application/json"},
        )
        with urllib.request.urlopen(request) as res:
            edited = json.loads(res.read().decode("utf-8"))
        self.assertEqual(edited["siteBod"]["loginUser"], "tpm")
        edited_raw = record_path.read_text(encoding="utf-8")
        self.assertEqual(json.loads(edited_raw)["loginUser"], "tpm")
        self.assertNotIn(secret, edited_raw)
        self.assertNotIn("drew", edited_raw)

        old_folder = Path(self.tmp.name) / "site-bods" / "bod-old-login"
        old_folder.mkdir(parents=True)
        old_path = old_folder / "record.json"
        old_path.write_text(
            json.dumps({"id": "bod-old-login", "name": "Before login user", "siteCode": "OLD4"})
            + "\n",
            encoding="utf-8",
        )
        before = old_path.read_bytes()
        with self._open(self.base + "/api/site-bods") as res:
            snap = json.loads(res.read().decode("utf-8"))
        old = next(row for row in snap["siteBods"] if row["id"] == "bod-old-login")
        self.assertEqual(old["loginUser"], "")
        self.assertEqual(old_path.read_bytes(), before)


if __name__ == "__main__":
    unittest.main()
