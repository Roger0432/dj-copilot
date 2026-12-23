"""Offline DSP for steady tempo, common-time music."""

import numpy as np
from scipy import signal
import soundfile as sf

MAJOR = [8, 3, 10, 5, 12, 7, 2, 9, 4, 11, 6, 1]
MINOR = [5, 12, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10]


def camelot(x, sr):
    freq, power = signal.welch(x, sr, nperseg=8192)
    mask = (freq > 85) & (freq < 1600)
    notes = np.rint(69 + 12 * np.log2(freq[mask] / 440)).astype(int)
    chroma = np.bincount(notes % 12, weights=np.sqrt(power[mask]), minlength=12)
    profiles = [
        (
            MAJOR,
            "B",
            [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88],
        ),
        (
            MINOR,
            "A",
            [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17],
        ),
    ]
    return max(
        (chroma @ np.roll((p - np.mean(p)) / np.std(p), n), f"{wheel[n]}{mode}")
        for wheel, mode, p in profiles
        for n in range(12)
    )[1]


def grid(x, duration):
    # Positive spectral flux sampled at 100 Hz. Refine tempo over the full track.
    frames = np.lib.stride_tricks.sliding_window_view(x, 400)[::100]
    spectrum = np.abs(np.fft.rfft(frames * np.hanning(400), axis=1))
    onset = np.maximum(0, np.diff(spectrum, axis=0)).sum(axis=1)
    onset -= onset.mean()
    ac = signal.correlate(onset, onset, mode="full")[len(onset) - 1 :]
    lag = 34 + np.argmax(ac[34:76])
    n = 2 ** (len(onset) * 16).bit_length()
    fft = np.fft.rfft(onset, n)
    lo, hi = int(n / (lag + 1.5)), int(n / (lag - 1.5))
    k = lo + np.argmax(abs(fft[lo:hi]))
    period = n / k / 100
    phase = (-np.angle(fft[k]) / (2 * np.pi) * period + 0.02) % period
    if phase > period - 0.035 or phase < 0.035:
        phase = 0
    beats = np.arange(phase, duration, period)
    accents = [
        np.mean(
            [np.max(abs(x[int(t * 10000) : int(t * 10000) + 900])) for t in beats[i::4]]
        )
        for i in range(4)
    ]
    first = int(np.argmax(accents)) if np.ptp(accents) > 0.08 else 0
    return (
        round(60 / period, 2),
        beats.round(4).tolist(),
        beats[first::4].round(4).tolist(),
    )


def sections(x, bars):
    # Approximate boundaries from changes in energy across groups of bars.
    energy = np.array(
        [
            np.mean(part**2)
            for part in np.array_split(x, (np.array(bars[1:]) * 10000).astype(int))
        ]
    )
    size = len(bars)
    smooth = signal.convolve(energy, np.ones(min(4, size)) / min(4, size), mode="same")

    def boundary(low, high, sign):
        return max(
            range(int(size * low), max(int(size * low) + 1, int(size * high))),
            key=lambda j: sign * (smooth[j] - smooth[max(0, j - 1)]),
        )

    return dict(
        intro=0,
        verse=bars[boundary(0.09, 0.28, 1)],
        drop=bars[boundary(0.32, 0.70, 1)],
        outro=bars[boundary(0.74, 0.95, -1)],
    )


def analyze(path):
    with sf.SoundFile(path) as f:
        duration = len(f) / f.samplerate
        if duration < 12:
            raise ValueError("Calen almenys 12 segons")
        x = np.concatenate(
            [
                signal.resample_poly(block.mean(axis=1), 10000, f.samplerate)
                for block in f.blocks(
                    blocksize=f.samplerate * 10, dtype="float32", always_2d=True
                )
            ]
        )
    bpm, beats, bars = grid(x, duration)
    peaks = np.array([np.max(abs(p)) for p in np.array_split(x, 720)])
    return dict(
        duration=duration,
        bpm=bpm,
        beats=beats,
        bars=bars,
        key=camelot(x, 10000),
        sections=sections(x, bars),
        peaks=(peaks / max(0.001, peaks.max())).round(3).tolist(),
    )
