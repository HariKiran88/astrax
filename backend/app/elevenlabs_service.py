"""Optional ElevenLabs narration provider. Secrets stay in local app data."""

import json
import os
import urllib.error
import urllib.request


class ElevenLabsError(Exception):
    pass


API = "https://api.elevenlabs.io/v1"


def _key() -> str:
    key = os.getenv("ELEVENLABS_API_KEY", "").strip()
    if not key:
        raise ElevenLabsError("Add an ElevenLabs API key in Provider settings.")
    return key


def _request(path: str, payload: dict | None = None) -> bytes:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    request = urllib.request.Request(
        f"{API}/{path}",
        data=data,
        headers={
            "xi-api-key": _key(),
            "Accept": "application/json" if payload is None else "audio/mpeg",
            **({"Content-Type": "application/json"} if payload is not None else {}),
        },
        method="POST" if payload is not None else "GET",
    )
    try:
        with urllib.request.urlopen(request, timeout=180) as response:
            return response.read()
    except urllib.error.HTTPError as error:
        detail = error.read().decode("utf-8", errors="replace")
        try:
            message = json.loads(detail).get("detail", detail)
        except json.JSONDecodeError:
            message = detail
        if isinstance(message, list):
            message = "; ".join(str(item.get("msg", item)) for item in message)
        raise ElevenLabsError(f"ElevenLabs error {error.code}: {message}") from error
    except OSError as error:
        raise ElevenLabsError(f"Could not reach ElevenLabs: {error}") from error


def voices() -> list[dict]:
    payload = json.loads(_request("voices"))
    return [
        {
            "id": str(voice.get("voice_id") or ""),
            "name": str(voice.get("name") or "Unnamed voice"),
            "category": str(voice.get("category") or ""),
            "labels": voice.get("labels") if isinstance(voice.get("labels"), dict) else {},
        }
        for voice in payload.get("voices", [])
        if voice.get("voice_id")
    ]


def synthesize(voice_id: str, text: str, style: str) -> bytes:
    profiles = {
        "documentary": {"stability": 0.62, "similarity_boost": 0.78, "style": 0.24},
        "cinematic": {"stability": 0.46, "similarity_boost": 0.82, "style": 0.52},
        "intense": {"stability": 0.34, "similarity_boost": 0.86, "style": 0.78},
    }
    if style not in profiles:
        raise ElevenLabsError("Unknown ElevenLabs delivery style.")
    return _request(
        f"text-to-speech/{voice_id}?output_format=mp3_44100_128",
        {
            "text": text,
            "model_id": "eleven_multilingual_v2",
            "voice_settings": {
                **profiles[style],
                "use_speaker_boost": True,
            },
        },
    )
