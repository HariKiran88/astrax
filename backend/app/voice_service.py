"""Bundled offline storytelling voices powered by Piper."""

import io
import array
import math
import threading
import wave
from pathlib import Path

from piper_tts import PiperVoice, SynthesisConfig

from .paths import VOICES


class VoiceError(Exception):
    pass


VOICE_DEFINITIONS = {
    "english": {
        "label": "English - Norman",
        "language": "en-US",
        "model": "english/en_US-norman-medium.onnx",
        "license": "Public domain training recordings",
    },
    "hindi": {
        "label": "Hindi - Rohan",
        "language": "hi-IN",
        "model": "hindi/hi_IN-rohan-medium.onnx",
        "license": "IIT Madras Indic TTS license; redistribution caveats documented",
    },
    "telugu": {
        "label": "Telugu - Venkatesh",
        "language": "te-IN",
        "model": "telugu/te_IN-venkatesh-medium.onnx",
        "license": "CC BY 4.0 dataset; attribution required",
    },
}

STYLES = {
    "documentary": {
        "rate": 0.98,
        "pitch": 0.97,
        "silence": 0.22,
        "noise": 0.52,
        "noise_w": 0.55,
    },
    "cinematic": {
        "rate": 0.90,
        "pitch": 0.92,
        "silence": 0.34,
        "noise": 0.68,
        "noise_w": 0.78,
    },
    "intense": {
        "rate": 0.86,
        "pitch": 0.88,
        "silence": 0.40,
        "noise": 0.82,
        "noise_w": 0.92,
    },
}

_voices: dict[str, PiperVoice] = {}
_lock = threading.Lock()


def catalog() -> list[dict]:
    return [
        {
            "id": voice_id,
            **definition,
            "available": bool((VOICES / definition["model"]).is_file()),
        }
        for voice_id, definition in VOICE_DEFINITIONS.items()
    ]


def _shape_audio(wav_bytes: bytes, pitch: float) -> bytes:
    with wave.open(io.BytesIO(wav_bytes), "rb") as source:
        sample_rate = source.getframerate()
        channels = source.getnchannels()
        width = source.getsampwidth()
        raw = source.readframes(source.getnframes())
    samples = array.array("h")
    samples.frombytes(raw)
    target_length = max(1, round(len(samples) / pitch))
    shaped = array.array("h")
    peak = max(1, max((abs(sample) for sample in samples), default=1))
    for output_index in range(target_length):
        source_index = output_index * pitch
        left = int(source_index)
        right = min(left + 1, len(samples) - 1)
        fraction = source_index - left
        sample = samples[left] * (1 - fraction) + samples[right] * fraction
        normalized = sample / peak
        compressed = math.copysign(abs(normalized) ** 0.78, normalized)
        fade = min(1.0, output_index / 180, (target_length - output_index) / 180)
        shaped.append(max(-32767, min(32767, round(compressed * 30000 * max(0.0, fade)))))
    output = io.BytesIO()
    with wave.open(output, "wb") as target:
        target.setframerate(sample_rate)
        target.setnchannels(channels)
        target.setsampwidth(width)
        target.writeframes(shaped.tobytes())
    return output.getvalue()


def synthesize(
    voice_id: str,
    text: str,
    rate: float = 1.0,
    style: str = "cinematic",
) -> bytes:
    definition = VOICE_DEFINITIONS.get(voice_id)
    if definition is None:
        raise VoiceError("Unknown bundled voice.")
    cleaned = text.strip()
    if not cleaned:
        raise VoiceError("Narration text cannot be empty.")
    if len(cleaned) > 1200:
        raise VoiceError("Narration lines are limited to 1200 characters.")
    profile = STYLES.get(style)
    if profile is None:
        raise VoiceError("Unknown narration style.")
    model_path = VOICES / definition["model"]
    if not model_path.is_file():
        raise VoiceError(f'The bundled {definition["label"]} model is missing.')
    with _lock:
        voice = _voices.get(voice_id)
        if voice is None:
            voice = PiperVoice.load(model_path)
            _voices[voice_id] = voice
        output = io.BytesIO()
        with wave.open(output, "wb") as wav_file:
            voice.synthesize_wav(
                cleaned,
                wav_file,
                syn_config=SynthesisConfig(
                    length_scale=max(0.5, min(2.0, 1 / (rate * profile["rate"]))),
                    noise_scale=profile["noise"],
                    noise_w_scale=profile["noise_w"],
                    sentence_silence=profile["silence"],
                ),
            )
        return _shape_audio(output.getvalue(), profile["pitch"])
