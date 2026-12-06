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
from urllib.parse import urlparse

# HTTP body cap is higher (base64 overhead). Decoded artifacts stay under this.
MAX_ARTIFACT_BYTES = 24 * 1024 * 1024

_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$")
_RESERVED_IDS = frozenset({"migrate", "index"})
_RAILS = frozenset({"Rack Server / HGX", "Rack Scale (NVL72)"})
_SITE_RAILS = frozenset({"HGX / NVL8 rack server", "Rack Scale / NVL72"})
_HGX_RAIL = "HGX / NVL8 rack server"
_RACK_RAIL = "Rack Scale / NVL72"
_RACK_STANDARDS = frozenset({'19" rack', "OCP v3 rack"})
_RACK_COOLINGS = frozenset({"liquid", "hybrid", "air"})
_COOLING_CAPABILITIES = frozenset({"liquid", "liquid/air", "air"})
_FABRICS = frozenset({"InfiniBand", "RoCEv2"})
_RACK_LINES = ("gpu", "cpu", "storage", "edge", "demarc")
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
    if not family.strip() or rail not in _SITE_RAILS:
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
            "Total storage (PB)",
            "Total storage in PB is required when storage nodes are set.",
        )
    sla = record.get("sla") if isinstance(record.get("sla"), str) else ""
    if not sla.strip():
        add("sla", "SLA", "SLA is required.")
    su = record.get("suCount")
    if isinstance(su, bool) or not isinstance(su, (int, float)) or su < 1:
        add("su-count", "SU count", "SU count must be at least 1.")
    override = record.get("suBaselineOverride") if isinstance(record.get("suBaselineOverride"), str) else ""
    if _match_baseline(family, _canonical_rail(family, rail)) is None and not override.strip():
        add(
            "su-baseline",
            "Canonical SU baseline",
            "Choose a documented GPU family or record a foundation override. SU sizes are not invented.",
        )
    gpu = record.get("gpuCount")
    gpu_ok = not isinstance(gpu, bool) and isinstance(gpu, (int, float)) and gpu > 0
    if not _gpu_family_matches(family) or not gpu_ok:
        detail = (
            "GPU family must match HGX (H100, H200, B200, B300) or NVL72 (GB300, Vera Rubin)."
            if not _gpu_family_matches(family)
            else "Enter Node counts for HGX or NVL72."
        )
        add("gpu-count", "GPU count", detail)
    cooling = record.get("coolingMode") if isinstance(record.get("coolingMode"), str) else ""
    needs_fluid = cooling in ("liquid", "hybrid", "rdhx")
    coolant = record.get("coolant") if isinstance(record.get("coolant"), str) else ""
    if needs_fluid and not coolant.strip():
        add("coolant", "Coolant", "Coolant is required for liquid, hybrid, and RDHX.")
    cdu = record.get("cduTopology") if isinstance(record.get("cduTopology"), str) else ""
    if not cdu.strip():
        add("cdu", "CDU", "Select a CDU topology.")
    elif needs_fluid and cdu == "none (air-only)":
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


def _gpu_family_matches(family: str) -> bool:
    key = (family or "").strip().lower()
    return key in {"h100", "h200", "b200", "b300", "gb300", "vera rubin"}


def _family_kind(family: str) -> str | None:
    key = (family or "").strip().lower()
    exact = {
        "h100": "hgx",
        "h200": "hgx",
        "b200": "hgx",
        "b300": "hgx",
        "gb300": "rack",
        "vera rubin": "rack",
    }
    if key in exact:
        return exact[key]
    if "vera rubin" in key or re.search(r"\bgb300\b", key):
        return "rack"
    if re.search(r"\b(h100|h200|b200|b300)\b", key):
        return "hgx"
    return None


def _kind_from_rail(rail: str) -> str | None:
    key = (rail or "").lower()
    if "nvl72" in key or "rack scale" in key:
        return "rack"
    if "nvl8" in key or "hgx" in key or "rack server" in key:
        return "hgx"
    return None


def _canonical_rail(family: str, rail: str) -> str:
    kind = _family_kind(family) or _kind_from_rail(rail)
    if kind == "hgx":
        return "Rack Server / HGX"
    if kind == "rack":
        return "Rack Scale (NVL72)"
    return ""


def _site_rail(family: str, rail: str) -> str:
    kind = _family_kind(family) or _kind_from_rail(rail)
    return _RACK_RAIL if kind == "rack" else _HGX_RAIL


def _baseline_gpus(family: str) -> int | None:
    key = (family or "").strip().lower()
    if key in ("h100", "h200", "b200"):
        return 256
    if key == "b300":
        return 576
    if key == "gb300":
        return 1152
    if key == "vera rubin":
        return 1008
    if "vera rubin" in key:
        return 1008
    if re.search(r"\bgb300\b", key):
        return 1152
    if re.search(r"\bb300\b", key):
        return 576
    if re.search(r"\b(h100|h200|b200)\b", key):
        return 256
    return None


def _opt_int(value: object) -> int | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return int(value)


def _match_fabric(value: object) -> str | None:
    if not isinstance(value, str):
        return None
    key = value.lower()
    roce = "roce" in key
    ib = "infiniband" in key
    if roce and ib:
        return None
    if roce:
        return "RoCEv2"
    if ib:
        return "InfiniBand"
    return None


def _migrate_fabric(record: dict) -> str:
    if "eastWestFabric" in record:
        current = record.get("eastWestFabric")
        if current in _FABRICS:
            return str(current)
        return ""
    east = record.get("eastWest") if isinstance(record.get("eastWest"), dict) else {}
    for key in ("type", "notes", "technology"):
        found = _match_fabric(east.get(key))
        if found:
            return found
    return ""


def _rack_quantity(value: object) -> int | str:
    """A count, including 0, or N/A. Missing and invalid values stay 0."""
    if isinstance(value, str) and value.strip().lower() == "n/a":
        return "N/A"
    if isinstance(value, bool):
        return 0
    if isinstance(value, str):
        text = value.strip()
        if not text.isdigit():
            return 0
        return int(text)
    if isinstance(value, (int, float)):
        n = int(value)
        return n if n >= 0 else 0
    return 0


def _rack_line(value: object) -> dict:
    row = value if isinstance(value, dict) else {}
    standard = row.get("standard")
    cooling = row.get("cooling")
    return {
        "quantity": _rack_quantity(row.get("quantity")),
        "standard": standard if standard in _RACK_STANDARDS else "",
        "cooling": cooling if cooling in _COOLING_CAPABILITIES else "",
    }


def _migrate_racks(record: dict) -> dict:
    raw = record.get("racks") if isinstance(record.get("racks"), dict) else None
    cooling = ""
    if raw and raw.get("cooling") in _RACK_COOLINGS:
        cooling = raw["cooling"]
    elif record.get("coolingMode") in _RACK_COOLINGS:
        cooling = record["coolingMode"]
    plan = {key: {"quantity": 0, "standard": "", "cooling": ""} for key in _RACK_LINES}
    plan["cooling"] = cooling
    if not raw:
        return plan
    for key in _RACK_LINES:
        plan[key] = _rack_line(raw.get(key))
    return plan


def _migrate_platform(record: dict) -> None:
    """Fill GPU, fabric, and rack fields. Does not drop the record or touch artifacts."""
    family = record.get("gpuFamily") if isinstance(record.get("gpuFamily"), str) else ""
    rail = record.get("gpuRail") if isinstance(record.get("gpuRail"), str) else ""
    kind = _family_kind(family) or _kind_from_rail(rail)
    record["gpuRail"] = _site_rail(family, rail)
    record["eastWestFabric"] = _migrate_fabric(record)
    record["racks"] = _migrate_racks(record)

    had_nodes = "hgxNodeCount" in record
    had_racks = "nvl72RackCount" in record
    had_kept = "gpuCountKept" in record
    new_schema = had_nodes or had_racks or had_kept
    kept_flag = record.get("gpuCountKept") is True
    nodes = _opt_int(record.get("hgxNodeCount")) if had_nodes else None
    rack_count = _opt_int(record.get("nvl72RackCount")) if had_racks else None

    if new_schema:
        if kind == "hgx" and nodes is not None and not kept_flag:
            record["hgxNodeCount"] = nodes
            record["nvl72RackCount"] = rack_count if rack_count is not None else 0
            record["gpuCount"] = nodes * 8
            record["gpuCountKept"] = False
            return
        if kind == "rack" and rack_count is not None and not kept_flag:
            record["nvl72RackCount"] = rack_count
            record["hgxNodeCount"] = nodes if nodes is not None else 0
            record["gpuCount"] = rack_count * 72
            record["gpuCountKept"] = False
            return
        if kept_flag:
            gpu = _opt_int(record.get("gpuCount"))
            record["hgxNodeCount"] = None
            record["nvl72RackCount"] = None
            record["gpuCount"] = gpu
            record["gpuCountKept"] = gpu is not None
            return
        record["hgxNodeCount"] = nodes
        record["nvl72RackCount"] = rack_count
        record["gpuCount"] = None
        record["gpuCountKept"] = False
        return

    stored = _opt_int(record.get("gpuCount"))
    if stored is None:
        per_su = _baseline_gpus(family)
        su = _opt_int(record.get("suCount"))
        if per_su is not None and su is not None:
            stored = su * per_su
    if stored is None:
        record["hgxNodeCount"] = None
        record["nvl72RackCount"] = None
        record["gpuCount"] = None
        record["gpuCountKept"] = False
        return
    if kind == "hgx" and stored >= 0 and stored % 8 == 0:
        record["hgxNodeCount"] = stored // 8
        record["nvl72RackCount"] = 0
        record["gpuCount"] = stored
        record["gpuCountKept"] = False
        return
    if kind == "rack" and stored >= 0 and stored % 72 == 0:
        record["nvl72RackCount"] = stored // 72
        record["hgxNodeCount"] = 0
        record["gpuCount"] = stored
        record["gpuCountKept"] = False
        return
    record["hgxNodeCount"] = None
    record["nvl72RackCount"] = None
    record["gpuCount"] = stored
    record["gpuCountKept"] = True


def _ensure_block(out: dict, key: str) -> None:
    block = out.get(key)
    if not isinstance(block, dict):
        out[key] = _blank_switch()
        return
    for count_key in ("leafCount", "spineCount", "superSpineCount"):
        if isinstance(block.get(count_key), bool) or not isinstance(block.get(count_key), (int, float)):
            block[count_key] = 0
    for text_key in ("manufacturer", "model", "type", "notes"):
        if not isinstance(block.get(text_key), str):
            block[text_key] = ""


_SUBNET_VLAN_GROUPS = ("frontEnd", "services", "storage", "backend", "management")
_EDGE_SCOPES = ("In scope", "Not in scope", "Draft")
_NETRIS_DEPLOYMENTS = ("HA cluster", "appliance pair", "cloud-hosted", "other")
_PROJECT_TYPES = ("New", "Refit", "Move", "Expand")
_TARGET_USES = ("Eng/dev", "Reserved", "On Demand", "Lightning Platform")
_OEM_ODM = ("Dell", "SuperMicro", "HPE", "Lenovo", "ODM")
_DOC_URL_KEYS = ("rackElevation", "rackLayout", "p2pMatrix")
_HTTP_URL_RE = re.compile(r"^https?://\S+\Z", re.IGNORECASE)


def _blank_subnet_line() -> dict:
    return {"subnet": "", "vlan": ""}


def _subnet_line(row: object) -> dict | None:
    if not isinstance(row, dict):
        return None
    subnet = row.get("subnet")
    vlan = row.get("vlan")
    return {
        "subnet": subnet if isinstance(subnet, str) else "",
        "vlan": vlan if isinstance(vlan, str) else "",
    }


def _migrate_subnet_vlans(out: dict) -> None:
    """Five groups, each with at least one line. A lone older pair stays on Front End."""
    raw = out.get("subnetVlans")
    source = raw if isinstance(raw, dict) else None
    plan: dict = {}
    had_plan = False
    for key in _SUBNET_VLAN_GROUPS:
        lines: list = []
        rows = source.get(key) if source is not None else None
        if isinstance(rows, list):
            had_plan = True
            for row in rows:
                line = _subnet_line(row)
                if line is not None:
                    lines.append(line)
        plan[key] = lines or [_blank_subnet_line()]
    if not had_plan:
        legacy_subnet = out.get("ipSubnet") if isinstance(out.get("ipSubnet"), str) else ""
        legacy_vlan = out.get("vlan") if isinstance(out.get("vlan"), str) else ""
        if legacy_subnet or legacy_vlan:
            plan["frontEnd"] = [{"subnet": legacy_subnet, "vlan": legacy_vlan}]
    out["subnetVlans"] = plan
    out.pop("ipSubnet", None)
    out.pop("vlan", None)


def _optional_temperature(value: object) -> int | float | None:
    """A coolant temperature, or None when an older record has none. Zero is kept."""
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)):
        number = float(value)
    elif isinstance(value, str) and value.strip():
        try:
            number = float(value.strip())
        except ValueError:
            return None
    else:
        return None
    if number.is_integer():
        return int(number)
    return number


def _feed_side(value: object) -> str:
    if not isinstance(value, str):
        return ""
    side = value.strip().lower()
    if side in ("top", "bottom"):
        return side
    return ""


def _ensure_cooling_site(out: dict) -> None:
    """Cooling - Site Implementation fields. Missing keys stay empty, not defaulted."""
    for key in (
        "cduRedundancy",
        "cduConnectorValveType",
        "cduHoseLength",
        "cduHoseDiameter",
        "inRackCduVendors",
        "endOfRowCduVendors",
        "rdhxVendor",
        "rdhxConnectorType",
        "airInletTemperature",
        "airCfmRequirements",
    ):
        if not isinstance(out.get(key), str):
            out[key] = ""
    for key in ("cduConnection", "rdhxLiquidFeed", "rdhxPowerFeed"):
        out[key] = _feed_side(out.get(key))
    out["coolantInletC"] = _optional_temperature(out.get("coolantInletC"))
    out["coolantReturnMaxC"] = _optional_temperature(out.get("coolantReturnMaxC"))


def _documentation_url(value: object, *, reject: bool) -> str:
    """An http(s) URL, or empty when nothing was stored.

    A filled value that is not an http or https URL is rejected on write.
    On read it becomes empty so an older or hand-edited record still opens.
    """
    if not isinstance(value, str):
        return ""
    text = value.strip()
    if not text:
        return ""
    parsed = urlparse(text)
    if (
        _HTTP_URL_RE.match(text)
        and parsed.scheme.lower() in ("http", "https")
        and parsed.netloc
    ):
        return text
    if reject:
        raise SiteBodError("documentation_url_invalid")
    return ""


def _ensure_shape(out: dict) -> None:
    """Fill strings and nested plans so an older partial record still opens."""
    for key in (
        "name",
        "templateId",
        "siteCode",
        "location",
        "gpuFamily",
        "coolant",
        "notes",
        "sla",
        "approvedBy",
        "approvedAt",
        "issuedAt",
        "suBaselineOverride",
        "projectDetail",
    ):
        if not isinstance(out.get(key), str):
            out[key] = ""
    project_type = out.get("projectType")
    out["projectType"] = project_type if project_type in _PROJECT_TYPES else ""
    target_use = out.get("targetUse")
    out["targetUse"] = target_use if target_use in _TARGET_USES else ""
    for key in _DOC_URL_KEYS:
        out[key] = _documentation_url(out.get(key), reject=False)
    oem_odm = out.get("oemOdm")
    out["oemOdm"] = oem_odm if oem_odm in _OEM_ODM else ""
    if isinstance(out.get("powerBudgetMw"), bool) or not isinstance(out.get("powerBudgetMw"), (int, float)):
        out["powerBudgetMw"] = 0
    if isinstance(out.get("suCount"), bool) or not isinstance(out.get("suCount"), (int, float)):
        out["suCount"] = 0
    for key in ("northSouth", "eastWest", "management"):
        _ensure_block(out, key)
    cpu = out.get("cpu") if isinstance(out.get("cpu"), dict) else {}
    out["cpu"] = {
        "nodeCount": _as_int(cpu.get("nodeCount")),
        "rackCount": _as_int(cpu.get("rackCount")),
        "vendor": cpu.get("vendor") if isinstance(cpu.get("vendor"), str) else "",
        "currentStandardVersion": (
            cpu.get("currentStandardVersion")
            if isinstance(cpu.get("currentStandardVersion"), str)
            else ""
        ),
        "notes": cpu.get("notes") if isinstance(cpu.get("notes"), str) else "",
    }
    storage = out.get("storage") if isinstance(out.get("storage"), dict) else {}
    cap = storage.get("capacityPb")
    out["storage"] = {
        "nodeCount": _as_int(storage.get("nodeCount")),
        "capacityPb": cap if not isinstance(cap, bool) and isinstance(cap, (int, float)) else 0,
        "rackCount": _as_int(storage.get("rackCount")),
        "vendor": storage.get("vendor") if isinstance(storage.get("vendor"), str) else "",
        "currentStandardVersion": (
            storage.get("currentStandardVersion")
            if isinstance(storage.get("currentStandardVersion"), str)
            else ""
        ),
        "notes": storage.get("notes") if isinstance(storage.get("notes"), str) else "",
    }
    edge = out.get("edgeNetwork") if isinstance(out.get("edgeNetwork"), dict) else {}
    out["edgeNetwork"] = {
        "scope": edge.get("scope") if edge.get("scope") in _EDGE_SCOPES else "",
        "role": edge.get("role") if isinstance(edge.get("role"), str) else "",
        "technology": edge.get("technology") if isinstance(edge.get("technology"), str) else "",
        "topology": edge.get("topology") if isinstance(edge.get("topology"), str) else "",
        "rackCount": _as_int(edge.get("rackCount")),
        "notes": edge.get("notes") if isinstance(edge.get("notes"), str) else "",
    }
    netris = out.get("netris") if isinstance(out.get("netris"), dict) else {}
    out["netris"] = {
        "scope": netris.get("scope") if netris.get("scope") in _EDGE_SCOPES else "",
        "version": netris.get("version") if isinstance(netris.get("version"), str) else "",
        "deployment": netris.get("deployment") if netris.get("deployment") in _NETRIS_DEPLOYMENTS else "",
        "controllerCount": _as_int(netris.get("controllerCount")),
        "placement": netris.get("placement") if isinstance(netris.get("placement"), str) else "",
        "notes": netris.get("notes") if isinstance(netris.get("notes"), str) else "",
    }
    capability = out.get("coolingCapability")
    out["coolingCapability"] = capability if capability in _COOLING_CAPABILITIES else ""
    if out.get("coolingMode") not in ("liquid", "air", "hybrid", "rdhx"):
        out["coolingMode"] = "liquid"
    if out.get("cduTopology") not in ("in-rack", "end-of-row", "perimeter", "none (air-only)"):
        out["cduTopology"] = ""
    _ensure_cooling_site(out)
    _migrate_subnet_vlans(out)


def _normalize_site(record: dict) -> dict:
    out = dict(record)
    _ensure_shape(out)
    _migrate_platform(out)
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
    for key in _DOC_URL_KEYS:
        record[key] = _documentation_url(record.get(key), reject=True)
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
