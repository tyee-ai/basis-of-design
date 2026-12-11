#!/usr/bin/env python3
"""On-disk site BoD store.

Site records and rack matrices are JSON. Word .docx (and any other binary
artifact) is the original file bytes in ``artifact`` — never converted to
JSON or Markdown.
"""

from __future__ import annotations

import base64
import io
import json
import os
import re
import shutil
import threading
import zipfile
from datetime import datetime, timezone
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
_RACK_LINE_CHECKS = (
    ("gpu", "GPU"),
    ("cpu", "CPU"),
    ("storage", "Storage"),
    ("edge", "Edge"),
    ("demarc", "Demarc"),
    ("eastWestNetwork", "East-West network"),
    ("northSouthNetwork", "North-South network"),
    ("expansion", "Expansion"),
)
_RACK_LINES = tuple(key for key, _label in _RACK_LINE_CHECKS)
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

    def rename(self, site_id: str, new_name: object) -> dict:
        """Set the site project name and make this site's documents use that name.

        Word, distribution report, package, and export filenames follow the new
        project name, and the previous name is removed from their contents.
        Other sites, the index, and the rest of the data directory are left in place.
        A site with no generated files is still renamed.
        """
        with self._lock:
            self._check_id(site_id)
            if not isinstance(new_name, str):
                raise SiteBodError("name_required")
            cleaned = new_name.strip()
            if not cleaned:
                raise SiteBodError("name_required")
            if len(cleaned) > 200 or any(ord(char) < 32 for char in cleaned):
                raise SiteBodError("rename_invalid")
            folder = self._folder(site_id)
            record_path = folder / "record.json"
            if not record_path.is_file():
                raise SiteBodError("not_found", 404)
            record = self._read_json(record_path)
            if not isinstance(record, dict):
                raise SiteBodError("record_invalid", 500)
            old_name = record.get("name") if isinstance(record.get("name"), str) else ""
            if old_name == cleaned:
                return self._one(site_id)

            site_code = record.get("siteCode") if isinstance(record.get("siteCode"), str) else ""
            pairs = _rename_replacements(old_name, cleaned, site_code)
            files, renames = self._rename_plan(folder, pairs)
            scrubbed = _replace_json_value(record, pairs)
            if not isinstance(scrubbed, dict):
                raise SiteBodError("record_invalid", 500)
            scrubbed["name"] = cleaned
            scrubbed["updatedAt"] = _now_iso()
            prepared = _prepare_record(scrubbed, site_id)
            prepared["name"] = cleaned
            prepared["id"] = site_id
            record_bytes = json.dumps(prepared, indent=2).encode("utf-8") + b"\n"

            updates: list[tuple[Path, bytes]] = []
            for path in files:
                if path.resolve() == record_path.resolve():
                    continue
                data = path.read_bytes()
                updated = _scrub_bytes(path, data, pairs)
                if updated != data:
                    updates.append((path, updated))
            updates.append((record_path, record_bytes))
            for path, payload in updates:
                self._atomic_write(path, payload)
            for src, dest in renames:
                if src == dest:
                    continue
                if dest.exists() or dest.is_symlink():
                    raise SiteBodError("rename_target_exists")
                src.rename(dest)
            return self._one(site_id)

    def _rename_plan(
        self, folder: Path, pairs: list[tuple[str, str]]
    ) -> tuple[list[Path], list[tuple[Path, Path]]]:
        """Files to rewrite, and renames of files and directories whose names contain the old name."""
        root = folder.resolve()
        files: list[Path] = []
        entries: list[Path] = []
        if not folder.is_dir():
            return files, []
        for path in folder.rglob("*"):
            if path.is_symlink():
                resolved_parent = path.parent.resolve()
                if resolved_parent != root and root not in resolved_parent.parents:
                    continue
                entries.append(path)
                continue
            try:
                resolved = path.resolve()
            except OSError:
                continue
            if resolved != root and root not in resolved.parents:
                continue
            entries.append(path)
            if path.is_file():
                files.append(path)
        plan: list[tuple[Path, Path]] = []
        dests: list[Path] = []
        for path in entries:
            renamed = _filename_for_rename(path.name, pairs)
            dest = path.with_name(renamed)
            if dest.parent.resolve() != path.parent.resolve():
                raise SiteBodError("rename_invalid")
            plan.append((path, dest))
            dests.append(dest)
        if len(dests) != len(set(dests)):
            raise SiteBodError("rename_target_exists")
        for src, dest in plan:
            if dest == src:
                continue
            if dest.exists() or dest.is_symlink():
                raise SiteBodError("rename_target_exists")
            parent = dest.parent.resolve()
            if parent != root and root not in parent.parents:
                raise SiteBodError("rename_invalid")
        plan.sort(key=lambda item: len(item[0].parts), reverse=True)
        return files, plan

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


def _now_iso() -> str:
    now = datetime.now(timezone.utc)
    return now.strftime("%Y-%m-%dT%H:%M:%S.") + f"{now.microsecond // 1000:03d}Z"


def _safe_token(value: str) -> str:
    """Filename token for generated documents. Matches the browser download names."""
    return re.sub(r"[^A-Za-z0-9_.-]+", "_", value)


# Generated downloads. Rename retargets these so a stored copy follows the project name.
_DOCUMENT_SUFFIXES = (
    "-basis-of-design.docx",
    "-distribution-report.html",
    "-facility-package.md",
    "-network-package.md",
    "-deployment-package.md",
    "-procurement-package.md",
    "-site-bod.json",
)


def _xml_escape(value: str) -> str:
    return (
        value.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
        .replace("'", "&apos;")
    )


def _name_replacements(old_name: str, new_name: str) -> list[tuple[str, str]]:
    """One-pass substitutions for the stored project name, its filename token, and XML escapes."""
    if not isinstance(old_name, str) or not old_name.strip():
        return []
    pairs: list[tuple[str, str]] = []
    seen: set[str] = set()

    def add(src: str, dst: str) -> None:
        if not src or src == dst or src in seen:
            return
        seen.add(src)
        pairs.append((src, dst))

    stripped = old_name.strip()
    add(old_name, new_name)
    add(stripped, new_name)
    safe_src = _safe_token(stripped)
    safe_dst = _safe_token(new_name)
    if safe_src != stripped:
        add(safe_src, safe_dst)
    for src, dst in list(pairs):
        add(_xml_escape(src), _xml_escape(dst))
    pairs.sort(key=lambda item: len(item[0]), reverse=True)
    return pairs


def _document_filename_replacements(old_name: str, new_name: str, site_code: str) -> list[tuple[str, str]]:
    """Point saved Word, report, package, and export filenames at the new project name.

    Older downloads were named from the site code. Those files do not contain the
    project name, so a text replace of the old name would leave them behind.
    """
    new_token = _safe_token(new_name.strip()) if isinstance(new_name, str) else ""
    if not new_token:
        return []
    stems: list[str] = []
    old = old_name.strip() if isinstance(old_name, str) else ""
    if old:
        old_token = _safe_token(old)
        if old_token and old_token != new_token:
            stems.append(old_token)
    code = site_code.strip() if isinstance(site_code, str) else ""
    if code:
        code_token = _safe_token(code)
        if code_token and code_token != new_token and code_token not in stems:
            stems.append(code_token)
    pairs: list[tuple[str, str]] = []
    seen: set[str] = set()
    for stem in stems:
        for suffix in _DOCUMENT_SUFFIXES:
            src = f"{stem}{suffix}"
            dst = f"{new_token}{suffix}"
            if src == dst or src in seen:
                continue
            seen.add(src)
            pairs.append((src, dst))
    return pairs


def _rename_replacements(old_name: str, new_name: str, site_code: str) -> list[tuple[str, str]]:
    pairs = _name_replacements(old_name, new_name)
    seen = {src for src, _dst in pairs}
    for src, dst in _document_filename_replacements(old_name, new_name, site_code):
        if src in seen or src == dst:
            continue
        pairs.append((src, dst))
        seen.add(src)
    pairs.sort(key=lambda item: len(item[0]), reverse=True)
    return pairs


def _replace_text(value: str, pairs: list[tuple[str, str]]) -> str:
    if not value or not pairs:
        return value
    applicable = [(src, dst) for src, dst in pairs if src and src in value]
    if not applicable:
        return value
    pattern = re.compile("|".join(re.escape(src) for src, _dst in applicable))
    mapping = {src: dst for src, dst in applicable}
    return pattern.sub(lambda match: mapping[match.group(0)], value)


def _replace_json_value(value: object, pairs: list[tuple[str, str]], key: str | None = None):
    """Replace the old name in JSON string values. Keys and record ids stay put."""
    if isinstance(value, str):
        if key in {"id", "siteBodId"}:
            return value
        return _replace_text(value, pairs)
    if isinstance(value, list):
        return [_replace_json_value(item, pairs) for item in value]
    if isinstance(value, dict):
        return {item_key: _replace_json_value(item, pairs, item_key) for item_key, item in value.items()}
    return value


def _filename_for_rename(name: str, pairs: list[tuple[str, str]]) -> str:
    updated = _replace_text(name, pairs)
    updated = updated.replace("/", "-").replace("\\", "-").replace("\x00", "").strip()
    if updated in {"", ".", ".."}:
        raise SiteBodError("rename_invalid")
    return updated


def _replace_bytes_once(data: bytes, pairs: list[tuple[bytes, bytes]]) -> bytes:
    applicable = [(src, dst) for src, dst in pairs if src and src != dst and src in data]
    if not applicable:
        return data
    applicable.sort(key=lambda item: len(item[0]), reverse=True)
    pattern = re.compile(b"|".join(re.escape(src) for src, _dst in applicable))
    mapping = {src: dst for src, dst in applicable}
    return pattern.sub(lambda match: mapping[match.group(0)], data)


def _scrub_binary(data: bytes, pairs: list[tuple[str, str]]) -> bytes:
    encoded: list[tuple[bytes, bytes]] = []
    for src, dst in pairs:
        encoded.append((src.encode("utf-8"), dst.encode("utf-8")))
        encoded.append((src.encode("utf-16-le"), dst.encode("utf-16-le")))
        encoded.append((src.encode("utf-16-be"), dst.encode("utf-16-be")))
    return _replace_bytes_once(data, encoded)


def _is_zip(data: bytes) -> bool:
    return data.startswith((b"PK\x03\x04", b"PK\x05\x06", b"PK\x07\x08"))


def _scrub_zip_member(payload: bytes, pairs: list[tuple[str, str]]) -> bytes:
    try:
        text = payload.decode("utf-8")
    except UnicodeDecodeError:
        return _scrub_binary(payload, pairs)
    replaced = _replace_text(text, pairs)
    if replaced == text:
        return payload
    return replaced.encode("utf-8")


def _scrub_zip(data: bytes, pairs: list[tuple[str, str]]) -> bytes:
    with zipfile.ZipFile(io.BytesIO(data)) as source:
        changed = False
        members: list[tuple[zipfile.ZipInfo, str, bytes]] = []
        for info in source.infolist():
            payload = source.read(info.filename)
            renamed = _replace_text(info.filename, pairs)
            updated = _scrub_zip_member(payload, pairs)
            if renamed != info.filename or updated != payload:
                changed = True
            members.append((info, renamed, updated))
    if not changed:
        return data
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as dest:
        for info, renamed, payload in members:
            cloned = zipfile.ZipInfo(filename=renamed, date_time=info.date_time)
            cloned.compress_type = info.compress_type or zipfile.ZIP_DEFLATED
            cloned.external_attr = info.external_attr
            cloned.flag_bits = info.flag_bits
            dest.writestr(cloned, payload)
    return out.getvalue()


def _is_json_file(path: Path, data: bytes) -> bool:
    if path.suffix.lower() == ".json":
        return True
    stripped = data.lstrip()
    return stripped.startswith((b"{", b"["))


def _scrub_bytes(path: Path, data: bytes, pairs: list[tuple[str, str]]) -> bytes:
    if not pairs or not data:
        return data
    if _is_zip(data):
        try:
            return _scrub_zip(data, pairs)
        except zipfile.BadZipFile:
            pass
    if _is_json_file(path, data):
        try:
            parsed = json.loads(data.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            parsed = None
        if parsed is not None:
            replaced = _replace_json_value(parsed, pairs)
            if replaced == parsed:
                return data
            return json.dumps(replaced, indent=2).encode("utf-8") + b"\n"
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        return _scrub_binary(data, pairs)
    replaced_text = _replace_text(text, pairs)
    if replaced_text == text:
        return data
    return replaced_text.encode("utf-8")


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


def _text_state(value: object) -> str:
    return "valid" if isinstance(value, str) and value.strip() else "empty"


def _choice_state(value: object, options: tuple[str, ...] | frozenset[str]) -> str:
    if not isinstance(value, str) or not value.strip():
        return "empty"
    return "valid" if value in options else "invalid"


def _min_count_state(value: object, minimum: int) -> str:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or value == 0:
        return "empty"
    if value < minimum:
        return "invalid"
    return "valid"


def _marked_na(value: object) -> bool:
    return value is True


def _non_negative_int_state(value: object) -> str:
    """Missing is empty. 0 is valid. A fraction or a negative value does not match."""
    if value is None or value == "":
        return "empty"
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return "empty"
    if isinstance(value, float) and not value.is_integer():
        return "invalid"
    if int(value) < 0:
        return "invalid"
    return "valid"


def _optional_count(value: object):
    """A stored count, including 0. Missing stays empty instead of becoming zero."""
    if value is None or value == "":
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    if isinstance(value, float) and not value.is_integer():
        return value
    return int(value)


def _quantity_state(value: object) -> str:
    """Blank and zero are unset. A fraction or a negative value does not match."""
    if isinstance(value, bool) or not isinstance(value, (int, float)) or value == 0:
        return "empty"
    if value < 1 or int(value) != value:
        return "invalid"
    return "valid"


def _quantity_value(value: object):
    """Keep a stored quantity. Missing values stay empty instead of becoming zero."""
    if value is None or value == "":
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    if isinstance(value, float) and value.is_integer():
        return int(value)
    return value


def _optic_value(value: object) -> str:
    if value in ("MMF", "SMF"):
        return str(value)
    return ""


def _ensure_transceivers(out: dict) -> None:
    raw = out.get("transceivers") if isinstance(out.get("transceivers"), dict) else {}
    north = raw.get("northSouth") if isinstance(raw.get("northSouth"), dict) else {}
    east = raw.get("eastWest") if isinstance(raw.get("eastWest"), dict) else {}
    management = raw.get("management") if isinstance(raw.get("management"), dict) else {}
    out["transceivers"] = {
        "northSouth": {
            "notApplicable": _marked_na(north.get("notApplicable")),
            "hostToLeaf": _quantity_value(north.get("hostToLeaf")),
            "leafToSpine": _quantity_value(north.get("leafToSpine")),
            "spineToEdge": _quantity_value(north.get("spineToEdge")),
            "opticType": _optic_value(north.get("opticType")),
        },
        "eastWest": {
            "notApplicable": _marked_na(east.get("notApplicable")),
            "hostToLeaf": _quantity_value(east.get("hostToLeaf")),
            "leafToSpine": _quantity_value(east.get("leafToSpine")),
            "spineToSuperspine": _quantity_value(east.get("spineToSuperspine")),
            "opticType": _optic_value(east.get("opticType")),
        },
        "management": {
            "switchToAggregation": _quantity_value(management.get("switchToAggregation")),
        },
    }


def _positive_state(value: object) -> str:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or value == 0:
        return "empty"
    if value < 0:
        return "invalid"
    return "valid"


def _temperature_state(value: object) -> str:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return "empty"
    return "valid"


def _url_state(value: object) -> str:
    if not isinstance(value, str) or not value.strip():
        return "empty"
    text = value.strip()
    parsed = urlparse(text)
    if (
        _HTTP_URL_RE.match(text)
        and parsed.scheme.lower() in ("http", "https")
        and parsed.netloc
    ):
        return "valid"
    return "invalid"


def _keep(state: str, problems: list[str], message: str) -> str:
    if state != "valid":
        problems.append(message)
    return state


def _section(
    failures: list[dict],
    rule_id: str,
    rule: str,
    states: list[str],
    problems: list[str],
) -> None:
    if not states or all(state == "empty" for state in states):
        failures.append(
            {"id": rule_id, "rule": rule, "detail": "Nothing is entered in this section."}
        )
        return
    if all(state == "valid" for state in states):
        return
    detail = " ".join(dict.fromkeys(problems)) or "This section does not match the standard."
    failures.append({"id": rule_id, "rule": rule, "detail": detail})


def _family_state(family: str) -> str:
    if not family.strip():
        return "empty"
    return "valid" if _gpu_family_matches(family) else "invalid"


def _gpu_count_state(record: dict, family_state: str) -> str:
    if family_state == "empty":
        return "empty"
    if family_state != "valid":
        return "invalid"
    family = record.get("gpuFamily") if isinstance(record.get("gpuFamily"), str) else ""
    rail = record.get("gpuRail") if isinstance(record.get("gpuRail"), str) else ""
    kind = _family_kind(family) or _kind_from_rail(rail)
    kept = record.get("gpuCountKept") is True
    if not kept and kind == "hgx" and "hgxNodeCount" in record:
        nodes = _opt_int(record.get("hgxNodeCount"))
        if nodes is None:
            return "empty"
        return "valid" if nodes > 0 else "invalid"
    if not kept and kind == "rack" and "nvl72RackCount" in record:
        racks = _opt_int(record.get("nvl72RackCount"))
        if racks is None:
            return "empty"
        return "valid" if racks > 0 else "invalid"
    gpu = _opt_int(record.get("gpuCount"))
    if gpu is None:
        return "empty"
    return "valid" if gpu > 0 else "invalid"


def _baseline_state(record: dict, family_state: str) -> str:
    family = record.get("gpuFamily") if isinstance(record.get("gpuFamily"), str) else ""
    rail = record.get("gpuRail") if isinstance(record.get("gpuRail"), str) else ""
    override = record.get("suBaselineOverride") if isinstance(record.get("suBaselineOverride"), str) else ""
    if _match_baseline(family, _canonical_rail(family, rail)) is not None or override.strip():
        return "valid"
    return "invalid" if family_state == "valid" else "empty"


def _rail_state(family: str, family_state: str, rail: str) -> str:
    if family_state == "empty":
        return "empty"
    if family_state != "valid":
        return "valid"
    if not rail.strip():
        return "empty"
    if rail in (_site_rail(family, rail), _canonical_rail(family, rail)):
        return "valid"
    return "invalid"


def _leaf_state(record: dict, key: str) -> str:
    block = record.get(key)
    if not isinstance(block, dict):
        return "empty"
    return _min_count_state(block.get("leafCount"), 1)


def _ipv4_cidr(value: str) -> bool:
    match = re.fullmatch(r"(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})/(\d{1,2})", value.strip())
    if not match:
        return False
    octets = [int(match.group(index)) for index in range(1, 5)]
    prefix = int(match.group(5))
    return all(octet <= 255 for octet in octets) and prefix <= 32


def _vlan_ok(value: str) -> bool:
    if not re.fullmatch(r"\d{1,4}", value.strip()):
        return False
    number = int(value)
    return 1 <= number <= 4094


def _subnet_group_state(lines: object, backend: bool = False) -> str:
    if not isinstance(lines, list):
        return "empty"
    present: list[str] = []
    for line in lines:
        row = line if isinstance(line, dict) else {}
        subnet = row.get("subnet") if isinstance(row.get("subnet"), str) else ""
        vlan = row.get("vlan") if isinstance(row.get("vlan"), str) else ""
        role = row.get("role") if isinstance(row.get("role"), str) else ""
        subnet = subnet.strip()
        vlan = vlan.strip()
        role = role.strip()
        if _marked_na(row.get("notApplicable")):
            present.append("valid")
            continue
        if not subnet and not vlan and not (backend and role):
            continue
        role_ok = (not backend) or role in _BACKEND_ROLES
        if subnet and vlan and _ipv4_cidr(subnet) and _vlan_ok(vlan) and role_ok:
            present.append("valid")
        else:
            present.append("invalid")
    if not present:
        return "empty"
    return "valid" if all(state == "valid" for state in present) else "invalid"


def _subnet_group_problem(label: str, lines: object, backend: bool = False) -> str:
    rows = lines if isinstance(lines, list) else []
    for line in rows:
        row = line if isinstance(line, dict) else {}
        subnet = row.get("subnet") if isinstance(row.get("subnet"), str) else ""
        vlan = row.get("vlan") if isinstance(row.get("vlan"), str) else ""
        role = row.get("role") if isinstance(row.get("role"), str) else ""
        subnet = subnet.strip()
        vlan = vlan.strip()
        role = role.strip()
        if _marked_na(row.get("notApplicable")):
            continue
        if not subnet and not vlan and not (backend and role):
            continue
        if not subnet or not vlan:
            return f"{label} needs both an IP subnet and a VLAN."
        if not _ipv4_cidr(subnet):
            return f"{label} subnet must be an IPv4 CIDR, such as 10.0.0.0/24."
        if not _vlan_ok(vlan):
            return f"{label} VLAN must be a number from 1 to 4094."
        if backend and role not in _BACKEND_ROLES:
            return "Backend device must be iDRAC, PDU, or Switches."
    return f"{label} needs an IP subnet and a VLAN."


def _needs_fluid(mode: str) -> bool:
    return mode in ("liquid", "hybrid", "rdhx")


def _cdu_state(mode: str, cdu: object) -> str:
    if not isinstance(cdu, str) or not cdu.strip():
        return "empty"
    if cdu not in ("in-rack", "end-of-row", "perimeter", "none (air-only)"):
        return "invalid"
    if _needs_fluid(mode) and cdu == "none (air-only)":
        return "invalid"
    return "valid"


def canonical_failures(record: dict) -> list[dict]:
    """One failure per site-form section that is not pass.

    Pass is valid data. Fail is data that misses the standard.
    An empty section is failed - incomplete and still blocks approval.
    """
    failures: list[dict] = []
    family = record.get("gpuFamily") if isinstance(record.get("gpuFamily"), str) else ""
    rail = record.get("gpuRail") if isinstance(record.get("gpuRail"), str) else ""
    mode = record.get("coolingMode") if isinstance(record.get("coolingMode"), str) else ""
    cdu = record.get("cduTopology") if isinstance(record.get("cduTopology"), str) else ""
    family_state = _family_state(family)

    info_problems: list[str] = []
    _section(
        failures,
        "site-information",
        "Site Information",
        [
            _keep(_text_state(record.get("siteCode")), info_problems, "Site code is required."),
            _keep(_text_state(record.get("location")), info_problems, "Site location is required."),
            _keep(
                _positive_state(record.get("powerBudgetMw")),
                info_problems,
                "Power budget must be greater than 0 MW.",
            ),
            _keep(
                _choice_state(record.get("coolingCapability"), _COOLING_CAPABILITIES),
                info_problems,
                "Cooling capability must be liquid, liquid/air, or air.",
            ),
            _keep(_text_state(record.get("sla")), info_problems, "SLA is required."),
        ],
        info_problems,
    )

    name_problems: list[str] = []
    _section(
        failures,
        "site-project-name",
        "Site Project Name",
        [
            _keep(_text_state(record.get("templateId")), name_problems, "Template is required."),
            _keep(_text_state(record.get("name")), name_problems, "Project / BoD name is required."),
            _keep(_text_state(record.get("preparedBy")), name_problems, "Prepared by is required."),
        ],
        name_problems,
    )

    scope_problems: list[str] = []
    _section(
        failures,
        "project-scope",
        "Project Scope",
        [
            _keep(
                _choice_state(record.get("projectType"), _PROJECT_TYPES),
                scope_problems,
                "Type of project must be New, Refit, Move, or Expand.",
            ),
            _keep(
                _choice_state(record.get("targetUse"), _TARGET_USES),
                scope_problems,
                "Target use must be Eng/dev, Reserved, On Demand, or Lightning Platform.",
            ),
            _keep(_text_state(record.get("projectDetail")), scope_problems, "Project detail is required."),
        ],
        scope_problems,
    )

    doc_labels = (
        ("rackElevation", "Rack Elevation"),
        ("rackLayout", "Rack Layout"),
        ("p2pMatrix", "P2P Matrix"),
    )
    doc_problems: list[str] = []
    doc_states: list[str] = []
    for key, label in doc_labels:
        state = _url_state(record.get(key))
        message = (
            f"{label} must be an http or https URL."
            if state == "invalid"
            else f"{label} is required."
        )
        doc_states.append(_keep(state, doc_problems, message))
    _section(failures, "project-documentation", "Project documentation", doc_states, doc_problems)

    gpu_problems: list[str] = []
    gpu_count_state = _gpu_count_state(record, family_state)
    gpu_states = [
        _keep(
            family_state,
            gpu_problems,
            "GPU family must match HGX (H100, H200, B200, B300) or NVL72 (GB300, Vera Rubin)."
            if family_state == "invalid"
            else "GPU family is required.",
        ),
        _keep(
            _rail_state(family, family_state, rail),
            gpu_problems,
            "GPU rail must follow the GPU family.",
        ),
        _keep(
            _choice_state(record.get("oemOdm"), _OEM_ODM),
            gpu_problems,
            "OEM/ODM must be Dell, SuperMicro, HPE, Lenovo, or ODM.",
        ),
        _keep(
            _min_count_state(record.get("suCount"), 1),
            gpu_problems,
            "SU count must be at least 1.",
        ),
        _keep(
            _baseline_state(record, family_state),
            gpu_problems,
            "Choose a documented GPU family or record a foundation override. SU sizes are not invented.",
        ),
        gpu_count_state
        if family_state != "valid"
        else _keep(gpu_count_state, gpu_problems, "Enter Node counts for HGX or NVL72."),
    ]
    _section(failures, "gpu-family", "GPU Family", gpu_states, gpu_problems)

    switch_problems: list[str] = []
    switch_states = [
        _keep(
            _leaf_state(record, "northSouth"),
            switch_problems,
            "North-South leaf count must be at least 1.",
        ),
        _keep(
            _leaf_state(record, "eastWest"),
            switch_problems,
            "East-West leaf count must be at least 1.",
        ),
        _keep(
            _leaf_state(record, "management"),
            switch_problems,
            "Management leaf count must be at least 1.",
        ),
        _keep(
            _choice_state(record.get("eastWestFabric"), _FABRICS),
            switch_problems,
            "East-West fabric must be InfiniBand or RoCEv2.",
        ),
    ]
    _section(failures, "network-switches", "Network switches", switch_states, switch_problems)

    transceivers = record.get("transceivers") if isinstance(record.get("transceivers"), dict) else {}
    north = transceivers.get("northSouth") if isinstance(transceivers.get("northSouth"), dict) else {}
    east = transceivers.get("eastWest") if isinstance(transceivers.get("eastWest"), dict) else {}
    management_optics = (
        transceivers.get("management") if isinstance(transceivers.get("management"), dict) else {}
    )
    transceiver_problems: list[str] = []

    def quantity_check(label: str, value: object) -> str:
        state = _quantity_state(value)
        message = (
            f"{label} quantity must be a whole number of at least 1."
            if state == "invalid"
            else f"{label} quantity is required."
        )
        return _keep(state, transceiver_problems, message)

    def optic_check(label: str, value: object) -> str:
        return _keep(
            _choice_state(value, ("MMF", "SMF")),
            transceiver_problems,
            f"{label} optic type must be MMF or SMF.",
        )

    north_states = (
        ["valid"]
        if _marked_na(north.get("notApplicable"))
        else [
            quantity_check("North-South host to leaf", north.get("hostToLeaf")),
            quantity_check("North-South leaf to spine", north.get("leafToSpine")),
            quantity_check("North-South spine to edge", north.get("spineToEdge")),
            optic_check("North-South", north.get("opticType")),
        ]
    )
    east_states = (
        ["valid"]
        if _marked_na(east.get("notApplicable"))
        else [
            quantity_check("East-West host to leaf", east.get("hostToLeaf")),
            quantity_check("East-West leaf to spine", east.get("leafToSpine")),
            quantity_check("East-West spine to superspine", east.get("spineToSuperspine")),
            optic_check("East-West", east.get("opticType")),
        ]
    )
    _section(
        failures,
        "transceivers",
        "Transceivers",
        [
            *north_states,
            *east_states,
            quantity_check(
                "Management switch to management aggregation",
                management_optics.get("switchToAggregation"),
            ),
        ],
        transceiver_problems,
    )

    subnets = record.get("subnetVlans") if isinstance(record.get("subnetVlans"), dict) else {}
    subnet_labels = (
        ("frontEnd", "Front End"),
        ("services", "Services"),
        ("storage", "Storage"),
        ("backend", "Backend"),
        ("management", "Management"),
    )
    subnet_problems: list[str] = []
    subnet_states = [
        _keep(
            _subnet_group_state(subnets.get(key), key == "backend"),
            subnet_problems,
            _subnet_group_problem(label, subnets.get(key), key == "backend"),
        )
        for key, label in subnet_labels
    ]
    _section(failures, "ip-subnet-vlan", "IP Subnet and VLAN", subnet_states, subnet_problems)

    cpu = record.get("cpu") if isinstance(record.get("cpu"), dict) else {}
    storage = record.get("storage") if isinstance(record.get("storage"), dict) else {}
    cpu_problems: list[str] = []
    if _marked_na(cpu.get("notApplicable")):
        cpu_states = ["valid"]
    else:
        cpu_states = [
            _keep(_min_count_state(cpu.get("nodeCount"), 1), cpu_problems, "CPU nodes are required."),
            _keep(
                _min_count_state(cpu.get("rackCount"), 1),
                cpu_problems,
                "CPU racks are required when CPU nodes are set.",
            ),
            _keep(_text_state(cpu.get("vendor")), cpu_problems, "CPU vendor is required."),
            _keep(
                _text_state(cpu.get("currentStandardVersion")),
                cpu_problems,
                "CPU current standard version is required.",
            ),
        ]
    if _marked_na(storage.get("notApplicable")):
        storage_states = ["valid"]
    else:
        storage_states = [
            _keep(
                _min_count_state(storage.get("nodeCount"), 1),
                cpu_problems,
                "Storage nodes are required.",
            ),
            _keep(
                _min_count_state(storage.get("rackCount"), 1),
                cpu_problems,
                "Storage racks are required when storage nodes are set.",
            ),
            _keep(
                _positive_state(storage.get("capacityPb")),
                cpu_problems,
                "Total storage in PB is required when storage nodes are set.",
            ),
            _keep(_text_state(storage.get("vendor")), cpu_problems, "Storage vendor is required."),
            _keep(
                _text_state(storage.get("currentStandardVersion")),
                cpu_problems,
                "Storage current standard version is required.",
            ),
        ]
    _section(
        failures,
        "cpu-storage",
        "CPU & storage",
        [*cpu_states, *storage_states],
        cpu_problems,
    )

    def scoped(rule_id: str, rule: str, block: dict, rest: list[tuple[str, str]]) -> None:
        scope = block.get("scope") if isinstance(block.get("scope"), str) else ""
        scope_state = _choice_state(scope, _EDGE_SCOPES)
        if scope_state == "valid" and scope == "Not in scope":
            return
        rest_states = [state for state, _message in rest]
        if scope_state == "empty" and all(state == "empty" for state in rest_states):
            failures.append(
                {"id": rule_id, "rule": rule, "detail": "Nothing is entered in this section."}
            )
            return
        problems: list[str] = []
        states = [
            _keep(
                scope_state,
                problems,
                "Scope does not match the standard."
                if scope_state == "invalid"
                else "Scope is required.",
            ),
            *[_keep(state, problems, message) for state, message in rest],
        ]
        _section(failures, rule_id, rule, states, problems)

    edge = record.get("edgeNetwork") if isinstance(record.get("edgeNetwork"), dict) else {}
    scoped(
        "edge-network",
        "Edge Network",
        edge,
        [
            (_text_state(edge.get("role")), "Edge role is required."),
            (_text_state(edge.get("technology")), "Edge technology is required."),
            (_text_state(edge.get("topology")), "Edge topology is required."),
            (_min_count_state(edge.get("rackCount"), 1), "Edge rack count must be at least 1."),
        ],
    )
    netris = record.get("netris") if isinstance(record.get("netris"), dict) else {}
    scoped(
        "netris",
        "Netris",
        netris,
        [
            (_text_state(netris.get("version")), "Netris version is required."),
            (
                _choice_state(netris.get("deployment"), _NETRIS_DEPLOYMENTS),
                "Netris deployment must be HA cluster, appliance pair, cloud-hosted, or other.",
            ),
            (
                _min_count_state(netris.get("controllerCount"), 1),
                "Netris controller count must be at least 1.",
            ),
            (
                _non_negative_int_state(netris.get("softgateCount")),
                "Netris softgate count must be a whole number of 0 or more."
                if _non_negative_int_state(netris.get("softgateCount")) == "invalid"
                else "Netris softgate count is required.",
            ),
            (_text_state(netris.get("placement")), "Netris placement is required."),
        ],
    )

    racks = record.get("racks")
    if not isinstance(racks, dict):
        _section(failures, "racks", "Racks", ["empty"], [])
    else:
        rack_problems: list[str] = []
        rack_states: list[str] = []
        for key, label in _RACK_LINE_CHECKS:
            line = racks.get(key) if isinstance(racks.get(key), dict) else {}
            if _marked_na(line.get("notApplicable")):
                rack_states.extend(["valid", "valid", "valid"])
                continue
            quantity = line.get("quantity", 0)
            quantity_state = (
                "valid"
                if quantity == "N/A"
                or (
                    not isinstance(quantity, bool)
                    and isinstance(quantity, (int, float))
                    and quantity >= 0
                )
                else "invalid"
            )
            rack_states.extend(
                [
                    _keep(
                        quantity_state,
                        rack_problems,
                        f"{label} rack quantity must be a whole number, including 0, or N/A.",
                    ),
                    _keep(
                        _choice_state(line.get("standard"), _RACK_STANDARDS),
                        rack_problems,
                        f'{label} rack type must be 19" rack or OCP v3 rack.',
                    ),
                    _keep(
                        _choice_state(line.get("cooling"), _COOLING_CAPABILITIES),
                        rack_problems,
                        f"{label} rack cooling must be liquid, liquid/air, or air.",
                    ),
                ]
            )
        rack_states.append(
            _keep(
                _choice_state(racks.get("cooling"), _RACK_COOLINGS),
                rack_problems,
                "Racks cooling must be liquid, hybrid, or air.",
            )
        )
        _section(failures, "racks", "Racks", rack_states, rack_problems)

    air_cooling = mode == "air"
    coolant_state = "valid" if air_cooling else _text_state(record.get("coolant"))
    cdu_state = _cdu_state(mode, cdu)
    if not cdu.strip():
        cdu_message = "Select a CDU topology."
    elif _needs_fluid(mode) and cdu == "none (air-only)":
        cdu_message = "CDU topology is required for liquid, hybrid, and RDHX."
    else:
        cdu_message = "CDU topology does not match the standard."
    cooling_problems: list[str] = []
    cooling_states = [
        _keep(
            _choice_state(mode, ("liquid", "air", "hybrid", "rdhx")),
            cooling_problems,
            "Cooling mode must be liquid, air, hybrid, or RDHX.",
        ),
    ]
    if not air_cooling:
        cooling_states.extend(
            [
                _keep(
                    coolant_state,
                    cooling_problems,
                    "Coolant is required for liquid, hybrid, and RDHX.",
                ),
                _keep(cdu_state, cooling_problems, cdu_message),
                _keep(
                    _text_state(record.get("cduRedundancy")),
                    cooling_problems,
                    "CDU redundancy is required.",
                ),
                _keep(
                    _temperature_state(record.get("coolantInletC")),
                    cooling_problems,
                    "Coolant inlet temperature is required.",
                ),
                _keep(
                    _temperature_state(record.get("coolantReturnMaxC")),
                    cooling_problems,
                    "Coolant return maximum is required.",
                ),
                _keep(
                    _text_state(record.get("cduConnectorValveType")),
                    cooling_problems,
                    "CDU connector / valve type is required.",
                ),
                _keep(
                    _text_state(record.get("cduHoseLength")),
                    cooling_problems,
                    "CDU hose length is required.",
                ),
                _keep(
                    _text_state(record.get("cduHoseDiameter")),
                    cooling_problems,
                    "CDU hose diameter is required.",
                ),
                _keep(
                    _choice_state(record.get("cduConnection"), ("top", "bottom")),
                    cooling_problems,
                    "CDU connection must be top or bottom.",
                ),
                _keep(
                    _text_state(record.get("inRackCduVendors")),
                    cooling_problems,
                    "In-rack CDU vendors are required.",
                ),
                _keep(
                    _text_state(record.get("endOfRowCduVendors")),
                    cooling_problems,
                    "End-of-row CDU vendors are required.",
                ),
                _keep(
                    _text_state(record.get("rdhxVendor")),
                    cooling_problems,
                    "RDHX vendor is required.",
                ),
                _keep(
                    _text_state(record.get("rdhxConnectorType")),
                    cooling_problems,
                    "RDHX connector type is required.",
                ),
                _keep(
                    _choice_state(record.get("rdhxLiquidFeed"), ("top", "bottom")),
                    cooling_problems,
                    "RDHX liquid feed must be top or bottom.",
                ),
                _keep(
                    _choice_state(record.get("rdhxPowerFeed"), ("top", "bottom")),
                    cooling_problems,
                    "RDHX power feed must be top or bottom.",
                ),
            ]
        )
    cooling_states.extend(
        [
            _keep(
                _text_state(record.get("airInletTemperature")),
                cooling_problems,
                "Air inlet temperature is required.",
            ),
        ]
    )
    _section(
        failures,
        "cooling",
        "Cooling - Site Implementation",
        cooling_states,
        cooling_problems,
    )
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
        "notApplicable": _marked_na(row.get("notApplicable")),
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
    plan = {
        key: {"notApplicable": False, "quantity": 0, "standard": "", "cooling": ""}
        for key in _RACK_LINES
    }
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
_BACKEND_ROLES = ("iDRAC", "PDU", "Switches")
_EDGE_SCOPES = ("In scope", "Not in scope", "Draft")
_NETRIS_DEPLOYMENTS = ("HA cluster", "appliance pair", "cloud-hosted", "other")
_PROJECT_TYPES = ("New", "Refit", "Move", "Expand")
_TARGET_USES = ("Eng/dev", "Reserved", "On Demand", "Lightning Platform")
_OEM_ODM = ("Dell", "SuperMicro", "HPE", "Lenovo", "ODM")
_DOC_URL_KEYS = ("rackElevation", "rackLayout", "p2pMatrix")
_HTTP_URL_RE = re.compile(r"^https?://\S+\Z", re.IGNORECASE)


def _blank_subnet_line(backend: bool = False) -> dict:
    line = {"notApplicable": False, "subnet": "", "vlan": ""}
    if backend:
        line["role"] = ""
    return line


def _subnet_line(row: object, backend: bool = False) -> dict | None:
    if not isinstance(row, dict):
        return None
    subnet = row.get("subnet")
    vlan = row.get("vlan")
    line = {
        "notApplicable": _marked_na(row.get("notApplicable")),
        "subnet": subnet if isinstance(subnet, str) else "",
        "vlan": vlan if isinstance(vlan, str) else "",
    }
    if backend:
        role = row.get("role")
        line["role"] = role if role in _BACKEND_ROLES else ""
    return line


def _migrate_subnet_vlans(out: dict) -> None:
    """Five groups, each with at least one line. A lone older pair stays on Front End."""
    raw = out.get("subnetVlans")
    source = raw if isinstance(raw, dict) else None
    plan: dict = {}
    had_plan = False
    for key in _SUBNET_VLAN_GROUPS:
        backend = key == "backend"
        lines: list = []
        rows = source.get(key) if source is not None else None
        if isinstance(rows, list):
            had_plan = True
            for row in rows:
                line = _subnet_line(row, backend)
                if line is not None:
                    lines.append(line)
        plan[key] = lines or [_blank_subnet_line(backend)]
    if not had_plan:
        legacy_subnet = out.get("ipSubnet") if isinstance(out.get("ipSubnet"), str) else ""
        legacy_vlan = out.get("vlan") if isinstance(out.get("vlan"), str) else ""
        if legacy_subnet or legacy_vlan:
            plan["frontEnd"] = [
                {"notApplicable": False, "subnet": legacy_subnet, "vlan": legacy_vlan}
            ]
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
        "coolingNotes",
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
        "preparedBy",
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
        "notApplicable": _marked_na(cpu.get("notApplicable")),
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
        "notApplicable": _marked_na(storage.get("notApplicable")),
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
        "softgateCount": _optional_count(netris.get("softgateCount")),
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
    _ensure_transceivers(out)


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
    login_user = out.get("loginUser")
    out["loginUser"] = login_user if isinstance(login_user, str) else ""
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
    for secret in ("password", "passwordHash", "passwd"):
        record.pop(secret, None)
    login_user = record.get("loginUser")
    if isinstance(login_user, str):
        record["loginUser"] = login_user
    else:
        record.pop("loginUser", None)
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
