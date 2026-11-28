"""
Mithi v2 Flash Indian Multilingual TTS Service
Provides local, zero-cost, 24 kHz Indian female voice synthesis for both Hindi (hi)
and Indian English (en), plus combined bilingual (hi + en) audio generation.
"""

import io
import logging
import os
import re
import sys
import threading
from collections import OrderedDict
from pathlib import Path
from typing import Optional, Tuple

import numpy as np

logger = logging.getLogger(__name__)

MITHI_MODEL_DIR = Path(__file__).resolve().parent.parent.parent / "models" / "mithi-v2-flash"
MITHI_FEMALE_VOICES = ("ahana", "charvi", "vaidehi", "malini", "jahnavi")
DEFAULT_FEMALE_VOICE = "ahana"
SAMPLE_RATE = 24000
MAX_CACHE_ENTRIES = 128

_LATIN_OR_NUM_RE = re.compile(r"[^A-Za-z0-9\s.,!?;:'\"()\-\/%°]+")


class MithiTTSService:
    """Thread-safe singleton wrapper around Oomni/mithi-v2-flash with WAV caching."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._synth_lock = threading.Lock()
        self._tts = None
        self._load_error: Optional[str] = None
        self._cache: OrderedDict[Tuple[str, str, str, str], bytes] = OrderedDict()

    def is_available(self) -> bool:
        return (MITHI_MODEL_DIR / "run.py").exists() and (MITHI_MODEL_DIR / "decoder.safetensors").exists()

    def _ensure_loaded(self):
        if self._tts is not None:
            return self._tts
        with self._lock:
            if self._tts is not None:
                return self._tts
            if not self.is_available():
                raise RuntimeError(f"Mithi v2 Flash model not found at {MITHI_MODEL_DIR}")
            try:
                import torch
                # Keep CPU responsive alongside FastAPI / MediaPipe
                torch.set_num_threads(max(1, min(4, os.cpu_count() or 4)))
                model_dir_str = str(MITHI_MODEL_DIR)
                if model_dir_str not in sys.path:
                    sys.path.insert(0, model_dir_str)
                from run import Mithi  # type: ignore

                self._tts = Mithi(model_dir_str, device="cpu")
                logger.info(
                    f"[MithiTTS] Loaded Mithi v2 Flash from {model_dir_str}. Female voices: {MITHI_FEMALE_VOICES}"
                )
                return self._tts
            except Exception as exc:
                self._load_error = str(exc)
                logger.error(f"[MithiTTS] Failed to load Mithi v2 Flash: {exc}")
                raise

    def warmup(self) -> None:
        """Preloads model weights into memory."""
        if self.is_available():
            try:
                self._ensure_loaded()
            except Exception as exc:
                logger.warning(f"[MithiTTS] Background warmup skipped: {exc}")

    @staticmethod
    def _clean_text_for_lang(text: str, lang: str) -> str:
        cleaned = " ".join((text or "").strip().split())
        if not cleaned:
            return ""
        if lang == "en":
            # Strip parenthetical Devanagari blocks when synthesizing pure English segment
            cleaned = re.sub(r"\([^)]*[\u0900-\u097F][^)]*\)", "", cleaned)
            cleaned = _LATIN_OR_NUM_RE.sub(" ", cleaned)
            cleaned = " ".join(cleaned.split())
        return cleaned

    @staticmethod
    def _encode_wav_bytes(audio: np.ndarray) -> bytes:
        import soundfile as sf

        buf = io.BytesIO()
        sf.write(buf, audio, SAMPLE_RATE, format="WAV", subtype="PCM_16")
        return buf.getvalue()

    def synthesize_wav(
        self,
        text: Optional[str] = None,
        text_hi: Optional[str] = None,
        lang: str = "bilingual",
        voice: Optional[str] = None,
    ) -> bytes:
        """
        Synthesizes WAV bytes using Mithi v2 Flash Indian female voice.
        lang: 'hi' (Hindi), 'en' (Indian English), or 'bilingual' (Hindi + pause + English).
        """
        chosen_voice = (voice or DEFAULT_FEMALE_VOICE).strip().lower()
        if chosen_voice not in MITHI_FEMALE_VOICES:
            chosen_voice = DEFAULT_FEMALE_VOICE

        norm_lang = (lang or "hi").strip().lower()
        if norm_lang not in ("hi", "en", "bilingual", "both"):
            norm_lang = "hi"
        if norm_lang == "both":
            norm_lang = "bilingual"

        en_text = self._clean_text_for_lang(text or "", "en")
        hi_text = self._clean_text_for_lang(text_hi or (text if norm_lang == "hi" else "") or "", "hi")

        cache_key = (en_text, hi_text, norm_lang, chosen_voice)
        with self._lock:
            if cache_key in self._cache:
                self._cache.move_to_end(cache_key)
                return self._cache[cache_key]

        tts = self._ensure_loaded()
        segments = []

        with self._synth_lock:
            if norm_lang in ("hi", "bilingual") and hi_text:
                segments.append(tts.synthesize(hi_text, lang="hi", voice=chosen_voice).astype(np.float32))
            if norm_lang in ("en", "bilingual") and en_text:
                if segments:
                    segments.append(np.zeros(int(0.35 * SAMPLE_RATE), dtype=np.float32))
                segments.append(tts.synthesize(en_text, lang="en", voice=chosen_voice).astype(np.float32))

        if not segments:
            raise ValueError("No non-empty Hindi or English text provided for TTS synthesis.")

        combined = np.clip(np.concatenate(segments), -1.0, 1.0)
        wav_bytes = self._encode_wav_bytes(combined)

        with self._lock:
            self._cache[cache_key] = wav_bytes
            if len(self._cache) > MAX_CACHE_ENTRIES:
                self._cache.popitem(last=False)

        return wav_bytes


mithi_tts_service = MithiTTSService()
