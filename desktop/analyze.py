"""Offline enrichment of the authenticated DJ Copilot library. Run from repo root."""

import argparse
import io
import json
import os
import re
import time
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

os.environ["OPENBLAS_NUM_THREADS"] = "1"
import numpy as np
import onnxruntime as rt
import requests
import soundfile as sf
from scipy.signal import resample_poly

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / "data/ai"
BASE = "https://dj-copilot-two.vercel.app"
MODEL = "effnet-voice-v1"


def mel_filters():
    # 96 Slaney mel triangles, unit area, from 0 to 8 kHz.
    log_step = np.log(6.4) / 27
    mel = np.linspace(0, 15 + np.log(8) / log_step, 98)
    hz = np.where(mel < 15, mel * 200 / 3, 1000 * np.exp((mel - 15) * log_step))
    f = np.arange(257)[:, None] * 16000 / 512
    a, b, c = hz[:-2], hz[1:-1], hz[2:]
    return (
        np.maximum(0, np.minimum((f - a) / (b - a), (c - f) / (c - b))) * 2 / (c - a)
    ).astype("f")


class Vocals:
    def __init__(self):
        settings = rt.SessionOptions()
        settings.intra_op_num_threads = 3
        settings.add_session_config_entry("session.intra_op.allow_spinning", "0")
        self.effnet, self.voice = [
            rt.InferenceSession(
                str(ROOT / "frontend/public/models" / (name + ".onnx")),
                settings,
                providers=["CPUExecutionProvider"],
            )
            for name in ("effnet", "voice")
        ]
        self.mel = mel_filters()

    def predict(self, raw):
        with sf.SoundFile(io.BytesIO(raw)) as file:
            waveform = np.concatenate(
                [
                    resample_poly(chunk.mean(axis=1), 16000, file.samplerate)
                    for chunk in file.blocks(
                        blocksize=file.samplerate * 10, dtype="float32", always_2d=True
                    )
                ]
            )
        n = int(np.ceil(len(waveform) / 32000))
        frames = np.lib.stride_tricks.sliding_window_view(
            np.pad(waveform, (256, 34000)), 512
        )[::256]
        values = []
        window = np.hanning(512).astype("f")
        for i in range(0, n, 8):
            patches = np.stack(
                [frames[j * 125 : j * 125 + 128] for j in range(i, min(i + 8, n))]
            )
            power = np.abs(np.fft.rfft(patches * window, axis=-1)).astype("f") ** 2
            x = np.log10(1 + 10000 * (power @ self.mel))
            (embeddings,) = self.effnet.run(["embeddings"], {"melspectrogram": x})
            (probs,) = self.voice.run(["activations"], {"embeddings": embeddings})
            values.extend(np.rint(probs[:, 1] * 100).astype(int).tolist())
        return {"model": MODEL, "voice": values}


def fetch(session, tid):
    r = session.get(BASE + "/api/audio/" + tid, timeout=90)
    r.raise_for_status()
    return r.content


def run():
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--offline-results", action="store_true", help="Save without publishing"
    )
    parser.add_argument("--cached-only", action="store_true")
    parser.add_argument("--limit", type=int)
    args = parser.parse_args()
    session = requests.Session()
    session.post(
        BASE + "/api/session",
        json={"password": (ROOT / "data/access.txt").read_text().strip()},
        timeout=20,
    ).raise_for_status()
    response = session.get(BASE + "/api/tracks", timeout=60)
    response.raise_for_status()
    ids = [
        t["id"]
        for t in response.json()
        if not t.get("ai") and re.fullmatch(r"[a-f0-9-]{36}\.(mp3|wav|flac)", t["id"])
    ][: args.limit]
    results = CACHE / "results"
    results.mkdir(parents=True, exist_ok=True)
    if args.cached_only:
        ids = [tid for tid in ids if (results / (tid + ".json")).exists()]
    print("Pendents", len(ids), flush=True)
    model = None
    failures = 0
    with ThreadPoolExecutor(max_workers=1) as pool:
        future = None
        for i, tid in enumerate(ids):
            path = results / (tid + ".json")
            try:
                if path.exists():
                    ai = json.loads(path.read_text())
                else:
                    if model is None:
                        model = Vocals()
                    pending, future = future, None
                    audio = pending.result() if pending else fetch(session, tid)
                    if (
                        i + 1 < len(ids)
                        and not (results / (ids[i + 1] + ".json")).exists()
                    ):
                        future = pool.submit(fetch, session, ids[i + 1])
                    ai = model.predict(audio)
                    tmp = path.with_suffix(".tmp")
                    tmp.write_text(json.dumps(ai))
                    tmp.replace(path)
                if not args.offline_results:
                    session.post(
                        BASE + "/api/enrich", json={"id": tid, "ai": ai}, timeout=35
                    ).raise_for_status()
                print(i + 1, "/", len(ids), "OK", time.strftime("%H:%M:%S"), flush=True)
            except Exception as exc:
                failures += 1
                print(
                    i + 1,
                    "ERROR",
                    type(exc).__name__,
                    getattr(getattr(exc, "response", None), "status_code", ""),
                    flush=True,
                )
                if failures >= 5:
                    break
    if failures:
        raise SystemExit(1)


if __name__ == "__main__":
    run()
