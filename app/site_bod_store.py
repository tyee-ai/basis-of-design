#!/usr/bin/env python3
"""On-disk site BoD store.

Site records and rack matrices are JSON. Word .docx (and any other binary
artifact) is the original file bytes in ``artifact`` — never converted to
JSON or Markdown.
"""

from __future__ import annotations

import base64
import json
import os
import re
import shutil
import threading
from pathlib import Path

# HTTP body cap is higher (base64 overhead). Decoded artifacts stay under this.
MAX_ARTIFACT_BYTES = 24 * 1024 * 1024

_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$")
_RESERVED_IDS = frozenset({"migrate", "index"})
_RAILS = frozenset({"Rack Server / HGX", "Rack Scale (NVL72)"})
_CATALOG_SOURCES = frozenset(
    {
        "gpuNodes",
        "gpuRacks",
        "cpuNodes",
        "cpuRacks",
        "storageNodes",
        "storageRacks",
        "nsLeaf",
        "nsSpine",
        "nsSuperSpine",
        "ewLeaf",
        "ewSpine",
        "ewSuperSpine",
        "mgmtLeaf",
        "mgmtSpine",
        "mgmtSuperSpine",
        "cdu",
        "knownRacks",
        "leafCables",
    }
)
# Documented SU baselines. Do not invent sizes here.
_CANONICAL = (
    ("Rack Server / HGX", "H100 / H200 / B200", 256),
    ("Rack Server / HGX", "B300", 576),
    ("Rack Scale (NVL72)", "GB300", 1152),
    ("Rack Scale (NVL72)", "Vera Rubin", 1008),
)


class SiteBodError(ValueError):
    def __init__(self, message: str, status: int = 400) -> None:
        super().__init__(message)
        self.status = status


class SiteBodStore:
    def __init__(self, root: str | Path) -> None:
        self.root = Path(root) / "site-bods"
        self.root.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()

    def snapshot(self) -> dict:
        with self._lock:
            return self._snapshot()

    def upsert(
        self,
        site_id: str,
        site: dict,
        *,
        artifact: str | None,
        rack: dict | None,
    ) -> dict:
        """Create or replace a site.

        ``artifact`` is the base64 payload when the client sent the field,
        or None when the field was omitted (keep the current file).
        ``""`` clears the file.
        """
        with self._lock:
            self._check_id(site_id)
            if not isinstance(site, dict):
                raise SiteBodError("site_must_be_object")
            record = _prepare_record(site, site_id)
            folder = self._folder(site_id)
            folder.mkdir(parents=True, exist_ok=True)
            is_new = not (folder / "record.json").is_file()
            self._apply_artifact(folder, artifact)
            self._atomic_write(
                folder / "record.json",
                json.dumps(record, indent=2).encode("utf-8") + b"\n",
            )
            if rack is not None:
                self._write_rack(site_id, rack)
            self._write_index(self._ordered_ids(site_id, is_new=is_new))
            return self._one(site_id)

    def save_rack(self, site_id: str, rack: dict) -> dict:
        with self._lock:
            self._check_id(site_id)
            folder = self._folder(site_id)
            if not (folder / "record.json").is_file():
                raise SiteBodError("not_found", 404)
            if not isinstance(rack, dict):
                raise SiteBodError("rack_must_be_object")
            stored = self._write_rack(site_id, rack)
            return {"rackMatrix": stored}

    def read_catalog(self) -> dict:
        with self._lock:
            path = self.root.parent / "equipment-catalog.json"
            if not path.is_file():
                return {"items": []}
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                return {"items": []}
            items = data.get("items") if isinstance(data, dict) else None
            if not isinstance(items, list):
                return {"items": []}
            return {"items": items}

    def write_catalog(self, items: list) -> dict:
        if not isinstance(items, list):
            raise SiteBodError("catalog_must_be_list")
        cleaned = []
        for item in items:
            if not isinstance(item, dict):
                raise SiteBodError("catalog_item_invalid")
            item_id = item.get("id")
            source = item.get("quantitySource")
            part = item.get("partNumber")
            if not isinstance(item_id, str) or not _ID_RE.match(item_id):
                raise SiteBodError("catalog_item_invalid")
            if source not in _CATALOG_SOURCES:
                raise SiteBodError("catalog_item_invalid")
            if not isinstance(part, str):
                raise SiteBodError("catalog_item_invalid")
            role = item.get("role") if isinstance(item.get("role"), str) else ""
            desc = item.get("description") if isinstance(item.get("description"), str) else ""
            cleaned.append(
                {
                    "id": item_id,
                    "role": role,
                    "partNumber": part,
                    "description": desc,
                    "quantitySource": source,
                }
            )
        payload = json.dumps({"items": cleaned}, indent=2).encode("utf-8") + b"\n"
        with self._lock:
            self._atomic_write(self.root.parent / "equipment-catalog.json", payload)
        return {"items": cleaned}

    def delete(self, site_id: str) -> None:
        with self._lock:
            self._check_id(site_id)
            folder = self._folder(site_id)
            if folder.exists():
                shutil.rmtree(folder)
            ids = [i for i in self._load_index() if i != site_id]
            self._write_index(ids)

    def migrate(self, site_bods: list, rack_matrices: list) -> tuple[dict, int]:
        """Import a browser's local site BoDs only when the server has none."""
        with self._lock:
            if not isinstance(site_bods, list) or not isinstance(rack_matrices, list):
                raise SiteBodError("migrate_body_invalid")
            existing = self._load_index()
            if existing:
                snap = self._snapshot()
                snap["migrated"] = False
                return snap, 409
            prepared: list[tuple[str, dict, bytes | None, dict | None]] = []
            seen: set[str] = set()
            racks_by_site: dict[str, dict] = {}
            for rack in rack_matrices:
                if not isinstance(rack, dict):
                    raise SiteBodError("rack_must_be_object")
                sid = rack.get("siteBodId")
                if isinstance(sid, str) and sid:
                    racks_by_site[sid] = rack
            for raw in site_bods:
                if not isinstance(raw, dict):
                    raise SiteBodError("site_must_be_object")
                site_id = raw.get("id")
                if not isinstance(site_id, str):
                    raise SiteBodError("site_id_required")
                self._check_id(site_id)
                if site_id in seen:
                    raise SiteBodError("duplicate_site_id")
                seen.add(site_id)
                if "artifactBinaryBase64" in raw and not isinstance(raw.get("artifactBinaryBase64"), str):
                    raise SiteBodError("artifact_must_be_string")
                artifact_b64 = raw.get("artifactBinaryBase64") if "artifactBinaryBase64" in raw else ""
                record = _prepare_record(raw, site_id)
                prepared.append(
                    (
                        site_id,
                        record,
                        _decode_artifact(artifact_b64 if isinstance(artifact_b64, str) else ""),
                        racks_by_site.get(site_id),
                    )
                )

            ids: list[str] = []
            try:
                for site_id, record, artifact_bytes, rack in prepared:
                    folder = self._folder(site_id)
                    folder.mkdir(parents=True, exist_ok=True)
                    self._write_artifact_bytes(folder, artifact_bytes)
                    self._atomic_write(
                        folder / "record.json",
                        json.dumps(record, indent=2).encode("utf-8") + b"\n",
                    )
                    if rack is not None:
                        self._write_rack(site_id, rack)
                    ids.append(site_id)
                self._write_index(ids)
            except Exception:
                for site_id in ids:
                    shutil.rmtree(self._folder(site_id), ignore_errors=True)
                raise
            snap = self._snapshot()
            snap["migrated"] = True
            return snap, 200

    def artifact_file(self, site_id: str) -> tuple[bytes, str, str]:
        with self._lock:
            self._check_id(site_id)
            folder = self._folder(site_id)
            record_path = folder / "record.json"
            blob = folder / "artifact"
            if not record_path.is_file() or not blob.is_file():
                raise SiteBodError("not_found", 404)
            record = self._read_json(record_path)
            name = record.get("artifactFileName")
            mime = record.get("artifactMimeType")
            filename = name if isinstance(name, str) and name.strip() else "artifact.bin"
            content_type = mime if isinstance(mime, str) and mime.strip() else "application/octet-stream"
            return blob.read_bytes(), _safe_filename(filename), content_type

    def _ordered_ids(self, site_id: str, *, is_new: bool) -> list[str]:
        """Index file order, then any records missing from it. New ids go last."""
        ids = self._read_index_file()
        for extra in self._discover_ids():
            if extra not in ids and extra != site_id:
                ids.append(extra)
        if site_id in ids:
            if is_new:
                ids = [i for i in ids if i != site_id] + [site_id]
        else:
            ids.append(site_id)
        return ids

    def _snapshot(self) -> dict:
        ids = self._load_index()
        if ids != self._read_index_file():
            self._write_index(ids)
        site_bods = []
        racks = []
        for site_id in ids:
            one = self._one(site_id)
            site_bods.append(one["siteBod"])
            if one["rackMatrix"] is not None:
                racks.append(one["rackMatrix"])
        return {"siteBods": site_bods, "rackMatrices": racks}

    def _one(self, site_id: str) -> dict:
        folder = self._folder(site_id)
        record_path = folder / "record.json"
        if not record_path.is_file():
            raise SiteBodError("not_found", 404)
        record = self._read_json(record_path)
        if not isinstance(record, dict):
            raise SiteBodError("record_invalid", 500)
        record = _present_site(record)
        blob = folder / "artifact"
        if blob.is_file():
            raw = blob.read_bytes()
            record["artifactBinaryBase64"] = base64.b64encode(raw).decode("ascii")
        else:
            record["artifactBinaryBase64"] = ""
        rack_path = folder / "rack.json"
        rack = self._read_json(rack_path) if rack_path.is_file() else None
        if rack is not None and not isinstance(rack, dict):
            rack = None
        return {"siteBod": record, "rackMatrix": rack}

    def _write_rack(self, site_id: str, rack: dict) -> dict:
        stored = dict(rack)
        stored["siteBodId"] = site_id
        if not isinstance(stored.get("id"), str) or not stored["id"].strip():
            stored["id"] = f"rack-{site_id}"
        folder = self._folder(site_id)
        folder.mkdir(parents=True, exist_ok=True)
        self._atomic_write(
            folder / "rack.json",
            json.dumps(stored, indent=2).encode("utf-8") + b"\n",
        )
        return stored

    def _apply_artifact(self, folder: Path, artifact: str | None) -> None:
        """None keeps the current file. A string replaces or clears it."""
        if artifact is None:
            return
        if not isinstance(artifact, str):
            raise SiteBodError("artifact_must_be_string")
        dest = folder / "artifact"
        if artifact == "":
            if dest.exists() or dest.is_symlink():
                dest.unlink()
            return
        self._write_artifact_bytes(folder, _decode_artifact(artifact))

    def _write_artifact_bytes(self, folder: Path, data: bytes | None) -> None:
        dest = folder / "artifact"
        if not data:
            if dest.exists() or dest.is_symlink():
                dest.unlink()
            return
        self._atomic_write(dest, data)

    def _folder(self, site_id: str) -> Path:
        folder = (self.root / site_id).resolve()
        root = self.root.resolve()
        if folder.parent != root:
            raise SiteBodError("bad_site_id")
        return folder

    def _check_id(self, site_id: str) -> None:
        if not isinstance(site_id, str) or not _ID_RE.match(site_id) or site_id in _RESERVED_IDS:
            raise SiteBodError("bad_site_id")
        if ".." in site_id:
            raise SiteBodError("bad_site_id")

    def _read_index_file(self) -> list[str]:
        path = self.root / "index.json"
        ids: list[str] = []
        if not path.is_file():
            return ids
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return ids
        if isinstance(data, dict) and isinstance(data.get("ids"), list):
            for item in data["ids"]:
                if isinstance(item, str) and self._is_valid_id(item) and item not in ids:
                    if (self._folder(item) / "record.json").is_file():
                        ids.append(item)
        return ids

    def _load_index(self) -> list[str]:
        ids = self._read_index_file()
        known = set(ids)
        for extra in self._discover_ids():
            if extra not in known:
                ids.append(extra)
        return ids

    def _discover_ids(self) -> list[str]:
        found = []
        if not self.root.is_dir():
            return found
        for child in sorted(self.root.iterdir(), key=lambda p: p.name):
            if not child.is_dir() or not self._is_valid_id(child.name):
                continue
            if (child / "record.json").is_file():
                found.append(child.name)
        return found

    def _is_valid_id(self, site_id: str) -> bool:
        try:
            self._check_id(site_id)
        except SiteBodError:
            return False
        return True

    def _write_index(self, ids: list[str]) -> None:
        payload = json.dumps({"ids": ids}, indent=2).encode("utf-8") + b"\n"
        self._atomic_write(self.root / "index.json", payload)

    @staticmethod
    def _read_json(path: Path):
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise SiteBodError("record_invalid", 500) from exc

    @staticmethod
    def _atomic_write(path: Path, data: bytes) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_name(path.name + ".tmp")
        with tmp.open("wb") as fh:
            fh.write(data)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp, path)


def _status_of(raw: object) -> str:
    if not isinstance(raw, str) or not raw.strip():
        return "draft"
    s = raw.strip().lower()
    if s in ("draft", "issued", "approved"):
        return s
    if "arb" in s or "issued" in s or "construction" in s:
        return "issued"
    if "approved" in s:
        return "issued"
    return "draft"


def _as_int(value: object) -> int:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return 0
    return int(value)


def _leaf(record: dict, key: str) -> int:
    block = record.get(key)
    if not isinstance(block, dict):
        return 0
    return _as_int(block.get("leafCount"))


def _match_baseline(family: str, rail: str):
    fam = (family or "").lower().split("/")[0].strip()
    if not fam:
        return None
    for row in _CANONICAL:
        if row[0] == rail and fam in row[1].lower():
            return row
    for row in _CANONICAL:
        if fam in row[1].lower():
            return row
    return None


def canonical_failures(record: dict) -> list[dict]:
    """Rules the server enforces before a site can be approved."""
    failures: list[dict] = []

    def add(rule_id: str, rule: str, detail: str) -> None:
        failures.append({"id": rule_id, "rule": rule, "detail": detail})

    site_code = record.get("siteCode") if isinstance(record.get("siteCode"), str) else ""
    location = record.get("location") if isinstance(record.get("location"), str) else ""
    if not site_code.strip() or not location.strip():
        add("site", "Site", "Site code and location are both required.")
    family = record.get("gpuFamily") if isinstance(record.get("gpuFamily"), str) else ""
    rail = record.get("gpuRail") if isinstance(record.get("gpuRail"), str) else ""
    if not family.strip() or rail not in _RAILS:
        add("platform", "Platform", "GPU family and rail are required.")
    power = record.get("powerBudgetMw")
    if isinstance(power, bool) or not isinstance(power, (int, float)) or power <= 0:
        add("capacity-power", "Capacity — power", "Power budget must be greater than 0 MW.")
    storage = record.get("storage") if isinstance(record.get("storage"), dict) else {}
    cpu = record.get("cpu") if isinstance(record.get("cpu"), dict) else {}
    stor_nodes = _as_int(storage.get("nodeCount"))
    stor_cap = storage.get("capacityPb")
    if stor_nodes > 0 and (
        isinstance(stor_cap, bool) or not isinstance(stor_cap, (int, float)) or stor_cap <= 0
    ):
        add(
            "capacity-storage",
            "Capacity — storage",
            "Storage capacity is required when storage nodes are set.",
        )
    sla = record.get("sla") if isinstance(record.get("sla"), str) else ""
    if not sla.strip():
        add("sla", "SLA", "SLA is required.")
    su = record.get("suCount")
    if isinstance(su, bool) or not isinstance(su, (int, float)) or su < 1:
        add("su-count", "SU count", "SU count must be at least 1.")
    override = record.get("suBaselineOverride") if isinstance(record.get("suBaselineOverride"), str) else ""
    if _match_baseline(family, rail) is None and not override.strip():
        add(
            "su-baseline",
            "Canonical SU baseline",
            "Choose a documented GPU family or record a foundation override. SU sizes are not invented.",
        )
        add("gpu-count", "GPU count", "No canonical SU baseline matches this GPU family and rail.")
    cooling = record.get("coolingMode") if isinstance(record.get("coolingMode"), str) else ""
    needs_fluid = cooling in ("liquid", "hybrid", "rdhx")
    coolant = record.get("coolant") if isinstance(record.get("coolant"), str) else ""
    if needs_fluid and not coolant.strip():
        add("coolant", "Coolant", "Coolant is required for liquid, hybrid, and RDHX.")
    cdu = record.get("cduTopology") if isinstance(record.get("cduTopology"), str) else ""
    if needs_fluid and cdu == "none (air-only)":
        add("cdu", "CDU", "CDU topology is required for liquid, hybrid, and RDHX.")
    if _leaf(record, "northSouth") < 1:
        add("ns-leaf", "North-South connectivity", "North-South leaf count must be at least 1.")
    if _leaf(record, "eastWest") < 1:
        add("ew-leaf", "East-West connectivity", "East-West leaf count must be at least 1.")
    if _leaf(record, "management") < 1:
        add("mgmt-leaf", "Management connectivity", "Management leaf count must be at least 1.")
    if _as_int(cpu.get("nodeCount")) > 0 and _as_int(cpu.get("rackCount")) < 1:
        add("cpu-racks", "CPU racks", "CPU racks are required when CPU nodes are set.")
    if stor_nodes > 0 and _as_int(storage.get("rackCount")) < 1:
        add("storage-racks", "Storage racks", "Storage racks are required when storage nodes are set.")
    return failures


def _blank_switch() -> dict:
    return {
        "leafCount": 0,
        "spineCount": 0,
        "superSpineCount": 0,
        "manufacturer": "",
        "model": "",
        "type": "",
        "notes": "",
    }


def _normalize_site(record: dict) -> dict:
    out = dict(record)
    out["status"] = _status_of(out.get("status"))
    for key in ("approvedBy", "approvedAt", "issuedAt", "sla"):
        if not isinstance(out.get(key), str):
            out[key] = ""
    if not isinstance(out.get("management"), dict):
        out["management"] = _blank_switch()
    validation = out.get("validation")
    if not isinstance(validation, dict) or not isinstance(validation.get("failures"), list):
        out["validation"] = {"checkedAt": "", "failures": []}
    return out


def _present_site(record: dict) -> dict:
    out = _normalize_site(record)
    if out["status"] == "approved" and (
        not out["approvedBy"].strip() or not out["approvedAt"].strip()
    ):
        out["status"] = "issued"
        out["approvedAt"] = ""
    return out


def _enforce_approval(record: dict) -> None:
    if record.get("status") != "approved":
        return
    approved_by = record.get("approvedBy") if isinstance(record.get("approvedBy"), str) else ""
    approved_at = record.get("approvedAt") if isinstance(record.get("approvedAt"), str) else ""
    if not approved_by.strip():
        raise SiteBodError("approval_requires_name")
    if not approved_at.strip():
        raise SiteBodError("approval_requires_time")
    submitted = record.get("validation")
    if not isinstance(submitted, dict) or not isinstance(submitted.get("failures"), list):
        raise SiteBodError("approval_requires_validation")
    if submitted["failures"] or canonical_failures(record):
        raise SiteBodError("approval_blocked_by_validation")


def _prepare_record(site: dict, site_id: str) -> dict:
    record = dict(site)
    record.pop("artifactBinaryBase64", None)
    record["id"] = site_id
    record = _normalize_site(record)
    _enforce_approval(record)
    return record


def _decode_artifact(artifact: str) -> bytes | None:
    if artifact == "":
        return None
    try:
        data = base64.b64decode(artifact, validate=True)
    except Exception as exc:
        raise SiteBodError("artifact_base64_invalid") from exc
    if len(data) > MAX_ARTIFACT_BYTES:
        raise SiteBodError("artifact_too_large")
    return data


def _safe_filename(name: str) -> str:
    base = os.path.basename(name.replace("\\", "/")).replace('"', "").replace("\r", "").replace("\n", "")
    base = base.strip() or "artifact.bin"
    return base[:180]
