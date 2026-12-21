"""Persistent narration audio cache stored in local Astrax app data."""

import hashlib
from pathlib import Path

from .paths import NARRATION_CACHE


def key(provider: str, voice: str, style: str, rate: float, text: str) -> str:
    source = "\0".join((provider, voice, style, str(round(rate, 3)), text))
    return hashlib.sha256(source.encode("utf-8")).hexdigest()


def path(
    provider: str,
    voice: str,
    style: str,
    rate: float,
    text: str,
    extension: str,
) -> Path:
    NARRATION_CACHE.mkdir(parents=True, exist_ok=True)
    return NARRATION_CACHE / f"{key(provider, voice, style, rate, text)}.{extension}"


def read(
    provider: str,
    voice: str,
    style: str,
    rate: float,
    text: str,
    extension: str,
) -> bytes | None:
    target = path(provider, voice, style, rate, text, extension)
    try:
        return target.read_bytes()
    except FileNotFoundError:
        return None


def write(
    provider: str,
    voice: str,
    style: str,
    rate: float,
    text: str,
    extension: str,
    data: bytes,
) -> bytes:
    target = path(provider, voice, style, rate, text, extension)
    temporary = target.with_suffix(f"{target.suffix}.tmp")
    temporary.write_bytes(data)
    temporary.replace(target)
    return data
