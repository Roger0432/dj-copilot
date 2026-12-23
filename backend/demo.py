"""Generate original, deterministic four-on-the-floor loops for local testing."""

from pathlib import Path
import numpy as np
import soundfile as sf

SONGS = [
    ("Solstice", "Neon Horizon", 120, 45),
    ("Mira Vale", "Afterglow", 124, 52),
    ("Orbit Theory", "Night Drive", 126, 47),
    ("Luna Mar", "Golden Hour", 118, 50),
    ("Kairo", "Deep Motion", 122, 45),
    ("Atlas North", "Daybreak", 128, 48),
]


def generate(folder: Path):
    folder.mkdir(parents=True, exist_ok=True)
    for i, (artist, title, bpm, root) in enumerate(SONGS):
        name = folder / f"{i + 1:02} {artist} - {title}.flac"
        if name.exists():
            continue
        rng = np.random.default_rng(i)
        sr = 24000
        beat = 60 / bpm
        t = np.arange(round(sr * beat * 256)) / sr
        b = t / beat
        u = t % beat
        half = t % (beat / 2)
        tau = 2 * np.pi
        noise = rng.normal(size=t.size)
        kick = (
            0.55
            * np.sin(tau * (51 * u + 2.9 * (1 - np.exp(-43 * u))))
            * np.exp(-13 * u)
        )
        hats = 0.075 * noise * np.exp(-95 * half) * (u >= beat / 2)
        clap = 0.11 * noise * np.exp(-28 * u) * (b.astype(int) % 2 == 1)
        chord = np.roll([0, -4, 3, -2], i)[(b // 8).astype(int) % 4]
        hz = 440 * 2 ** ((root + chord - 69) / 12)
        bass = 0.26 * np.sin(tau * hz * half / 2) * np.sin(np.pi * half * 2 / beat)
        arp = np.roll([0, 7, 12, 15, 12, 7, 19, 7], i)[(2 * b).astype(int) % 8]
        phase = tau * hz * 2 ** (arp / 12) * half
        lead = (
            (0.17 * np.sin(phase) + 0.045 * np.sin(phase * 2.01))
            * np.exp(-10 * half)
            * (1 - np.exp(-300 * half))
        )
        lead += 0.38 * np.roll(lead, round(0.75 * beat * sr))
        mix = (
            kick
            + hats
            + clap
            + bass * ((b >= 32) & (b < 224))
            + lead * np.select([b < 32, b < 112, b < 224], [0.14, 0.58, 1], default=0.2)
        )
        sf.write(name, np.tanh(mix) * np.minimum(1, (256 - b) / 4), sr)


if __name__ == "__main__":
    generate(Path("music/demo"))
