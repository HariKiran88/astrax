"""Filesystem locations shared by the backend.

RESOURCES holds read-only files shipped with the app (shared/, frontend/dist).
DATA holds user files (.env, saved projects, downloaded models). The desktop
app sets ASTRAX_RESOURCES and ASTRAX_DATA; running from source needs neither.
"""

import os
from pathlib import Path

_SOURCE_ROOT = Path(__file__).resolve().parents[2]

RESOURCES = Path(os.environ.get("ASTRAX_RESOURCES") or _SOURCE_ROOT)
DATA = Path(os.environ.get("ASTRAX_DATA") or _SOURCE_ROOT / "backend")
DATA.mkdir(parents=True, exist_ok=True)

SHARED = RESOURCES / "shared"
FRONTEND_DIST = RESOURCES / "frontend" / "dist"
TEMPLATES = RESOURCES / "frontend" / "public" / "templates"
ENV_FILE = DATA / ".env"
PROJECTS = DATA / "projects"
VOICES = next(
    (
        path
        for path in (RESOURCES / "voices", RESOURCES / "backend" / "voices")
        if path.is_dir()
    ),
    RESOURCES / "voices",
)
NARRATION_CACHE = DATA / "narration-cache"
