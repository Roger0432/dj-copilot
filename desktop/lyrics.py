"""Transcribe private uploads locally, saving only timed lines to the library."""

import argparse
import io
import json
import re
import time
from pathlib import Path

import requests
import soundfile as sf
from scipy.signal import resample_poly
from faster_whisper import WhisperModel

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / "data/lyrics"
BASE = "https://dj-copilot-two.vercel.app"


def transcribe(model, raw):
    audio, rate = sf.read(io.BytesIO(raw), dtype="float32", always_2d=True)
    mono = resample_poly(audio.mean(axis=1), 16000, rate)
    segments, _ = model.transcribe(
        mono,
        beam_size=1,
        condition_on_previous_text=False,
        word_timestamps=True,
        temperature=0,
        hallucination_silence_threshold=3,
    )
    lines = []
    for seg in segments:
        if (
            seg.avg_logprob < -1
            or seg.no_speech_prob > 0.65
            or seg.compression_ratio > 2.4
        ):
            continue
        if re.search(
            r"amara\.org|subtit(?:ul|le)|suscr[ií]bete|thanks for watching",
            seg.text,
            re.I,
        ):
            continue
        words = []
        for word in seg.words or []:
            words.append(word)
            if (
                word.end - words[0].start < 4
                and len(words) < 10
                and word is not seg.words[-1]
            ):
                continue
            text = "".join(w.word for w in words).strip()
            start, end = round(words[0].start, 2), round(word.end, 2)
            if (
                text
                and len(text) <= 240
                and end > start
                and end <= 902
                and (not lines or start > lines[-1][0])
                and sum(w.probability for w in words) / len(words) > 0.32
            ):
                lines.append([start, end, text])
            words = []
    return lines[:600]


def run():
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int)
    parser.add_argument("--offline-results", action="store_true")
    parser.add_argument("--cached-only", action="store_true")
    args = parser.parse_args()
    session = requests.Session()
    session.post(
        BASE + "/api/session",
        json={"password": (ROOT / "data/access.txt").read_text().strip()},
        timeout=30,
    ).raise_for_status()
    response = session.get(BASE + "/api/tracks", timeout=60)
    response.raise_for_status()
    tracks = [
        t
        for t in response.json()
        if not t.get("hasLyrics")
        and re.fullmatch(r"[a-f0-9-]{36}\.(mp3|wav|flac)", t["id"])
    ][: args.limit]
    CACHE.mkdir(parents=True, exist_ok=True)
    model = None
    failed = 0
    for i, track in enumerate(tracks, 1):
        tid = track["id"]
        path = CACHE / (tid + ".json")
        try:
            if path.exists():
                lines = json.loads(path.read_text(encoding="utf-8"))
            elif args.cached_only:
                continue
            else:
                if model is None:
                    model = WhisperModel(
                        "base", device="cpu", compute_type="int8", cpu_threads=3
                    )
                audio = session.get(BASE + "/api/audio/" + tid, timeout=90)
                audio.raise_for_status()
                lines = transcribe(model, audio.content)
                temp = path.with_suffix(".tmp")
                temp.write_text(json.dumps(lines), encoding="utf-8")
                temp.replace(path)
            if len(lines) < 3:
                print(i, "insufficient", flush=True)
                continue
            if not args.offline_results:
                session.post(
                    BASE + "/api/lyrics",
                    json={"id": tid, "source": "whisper", "lines": lines},
                    timeout=30,
                ).raise_for_status()
            print(i, len(tracks), len(lines), time.strftime("%H:%M:%S"), flush=True)
        except Exception as exc:
            print(
                i,
                type(exc).__name__,
                getattr(getattr(exc, "response", None), "status_code", ""),
                flush=True,
            )
            failed += 1
            if failed >= 5:
                break
    if failed:
        raise SystemExit(1)


if __name__ == "__main__":
    run()
