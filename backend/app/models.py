"""Sketchfab 3D assets: search, verified one-time download into a temp cache, and cleanup.

Assets live in the OS temp folder, are wiped on every server start, and can be cleared on demand.
"""

import io
import json
import os
import re
import shutil
import struct
import tempfile
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path

CACHE = Path(tempfile.gettempdir()) / "p5brush-studio-models"
API = "https://api.sketchfab.com/v3"
MAX_BYTES = 120 * 1024 * 1024
_UID = re.compile(r"^[0-9a-f]{32}$")


class ModelError(Exception):
    pass


def reset() -> None:
    shutil.rmtree(CACHE, ignore_errors=True)
    CACHE.mkdir(parents=True, exist_ok=True)


def _get(url: str, token: str | None = None, timeout: int = 40) -> bytes:
    headers = {"User-Agent": "p5brush-studio"}
    if token:
        headers["Authorization"] = f"Token {token}"
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=timeout) as response:
            blob = response.read(MAX_BYTES + 1)
    except urllib.error.HTTPError as error:
        if error.code in (401, 403):
            raise ModelError("Sketchfab rejected the API token. Check SKETCHFAB_TOKEN.") from error
        raise ModelError(f"Sketchfab error {error.code}.") from error
    except OSError as error:
        raise ModelError(f"Could not reach Sketchfab: {error}") from error
    if len(blob) > MAX_BYTES:
        raise ModelError("Model is larger than the 120 MB limit.")
    return blob


def search(query: str, count: int = 8) -> list[dict]:
    """Return candidates only; nothing is downloaded."""
    words = [w for w in query.lower().split() if w]

    def query_api(animated: bool) -> list[dict]:
        params = {"type": "models", "q": query, "downloadable": "true", "count": 24}
        if animated:
            params["animated"] = "true"
        return json.loads(_get(f"{API}/search?{urllib.parse.urlencode(params)}")).get("results", [])

    def relevant(items: list[dict]) -> list[dict]:
        return [r for r in items if all(w in r.get("name", "").lower() for w in words)]

    animated = query_api(True)
    results = relevant(animated)
    if len(results) < count:
        seen = {x["uid"] for x in results}
        results += [r for r in relevant(query_api(False)) if r["uid"] not in seen]
    results = (results or animated)[:count]
    out = []
    for item in results:
        thumbs = (item.get("thumbnails") or {}).get("images") or []
        thumb = min(thumbs, key=lambda i: abs(i.get("width", 0) - 200), default={}).get("url", "")
        out.append({
            "uid": item["uid"],
            "name": item["name"],
            "author": (item.get("user") or {}).get("displayName", ""),
            "license": (item.get("license") or {}).get("label", ""),
            "page": item.get("viewerUrl", ""),
            "faces": item.get("faceCount", 0),
            "animated": bool(item.get("isAnimated") or item.get("animationCount")),
            "thumbnail": thumb,
        })
    return out


def inspect(path: Path) -> dict:
    """Validate a glTF/GLB file and extract what a director needs: clips, parts, size."""
    try:
        if path.suffix.lower() == ".glb":
            data = path.read_bytes()
            if len(data) < 20 or data[:4] != b"glTF" or struct.unpack("<I", data[4:8])[0] != 2:
                raise ModelError("Not a valid GLB 2.0 file.")
            length, kind = struct.unpack("<II", data[12:20])
            if kind != 0x4E4F534A or 20 + length > len(data):
                raise ModelError("Corrupt GLB header.")
            doc = json.loads(data[20:20 + length].decode("utf-8"))
        else:
            doc = json.loads(path.read_text(encoding="utf-8"))
            for ref in (doc.get("buffers") or []) + (doc.get("images") or []):
                uri = ref.get("uri")
                if uri and not uri.startswith("data:") and not (path.parent / urllib.parse.unquote(uri)).exists():
                    raise ModelError(f"glTF is missing a referenced file: {uri}")
    except (ValueError, UnicodeDecodeError) as error:
        raise ModelError("Model file could not be parsed.") from error
    if not doc.get("meshes"):
        raise ModelError("Model contains no meshes.")
    lows, highs = [], []
    accessors = doc.get("accessors", [])
    for mesh in doc["meshes"]:
        for prim in mesh.get("primitives", []):
            index = (prim.get("attributes") or {}).get("POSITION")
            if index is not None and index < len(accessors):
                acc = accessors[index]
                if acc.get("min") and acc.get("max"):
                    lows.append(acc["min"])
                    highs.append(acc["max"])
    size = [round(max(h[i] for h in highs) - min(l[i] for l in lows), 2) for i in range(3)] if lows else []
    clips = [a.get("name") or f"animation_{i}" for i, a in enumerate(doc.get("animations") or [])]
    return {"clips": clips, "meshes": len(doc["meshes"]), "size": size, "rigged": bool(doc.get("skins"))}


def fetch(uid: str, meta: dict) -> dict:
    """Download, verify and register one model; return its asset record."""
    if not _UID.match(uid):
        raise ModelError("Invalid model id.")
    token = os.getenv("SKETCHFAB_TOKEN", "").strip()
    if not token:
        raise ModelError("Add your Sketchfab API token first (SKETCHFAB_TOKEN).")
    target = CACHE / uid
    if not (target / "asset.json").exists():
        links = json.loads(_get(f"{API}/models/{uid}/download", token))
        link = (links.get("glb") or links.get("gltf") or {}).get("url")
        if not link:
            raise ModelError("This model has no glTF download.")
        blob = _get(link, timeout=180)
        shutil.rmtree(target, ignore_errors=True)
        target.mkdir(parents=True, exist_ok=True)
        try:
            if blob[:2] == b"PK":
                with zipfile.ZipFile(io.BytesIO(blob)) as archive:
                    root = target.resolve()
                    for member in archive.namelist():
                        resolved = (target / member).resolve()
                        if resolved != root and root not in resolved.parents:
                            raise ModelError("Unsafe archive.")
                    archive.extractall(target)
            else:
                (target / "model.glb").write_bytes(blob)
            found = _find(target)
            if not found:
                raise ModelError("Download contained no glTF/GLB file.")
            report = inspect(CACHE / found)
        except (zipfile.BadZipFile, ModelError) as error:
            shutil.rmtree(target, ignore_errors=True)
            if isinstance(error, ModelError):
                raise
            raise ModelError("Downloaded archive is corrupt.") from error
        asset = {"id": uid, "url": f"/sketchfab-models/{found}", **report,
                 "name": meta.get("name", uid), "author": meta.get("author", ""),
                 "license": meta.get("license", ""), "page": meta.get("page", "")}
        (target / "asset.json").write_text(json.dumps(asset), encoding="utf-8")
    return json.loads((target / "asset.json").read_text(encoding="utf-8"))


def assets() -> list[dict]:
    out = []
    for meta in sorted(CACHE.glob("*/asset.json"), key=lambda p: p.stat().st_mtime):
        try:
            out.append(json.loads(meta.read_text(encoding="utf-8")))
        except ValueError:
            continue
    return out


def _find(folder: Path) -> str | None:
    for pattern in ("*.glb", "*.gltf"):
        match = next(folder.rglob(pattern), None)
        if match:
            return match.relative_to(CACHE).as_posix()
    return None
