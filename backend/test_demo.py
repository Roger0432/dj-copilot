"""Integration checks with a running server populated by python -m backend.demo."""
import json
import os
import unittest
from urllib.request import Request, urlopen

from .demo import SONGS

BASE = os.environ.get("APP_URL", "http://127.0.0.1:8086")


class DemoTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with urlopen(BASE + "/api/tracks", timeout=10) as response:
            cls.tracks = {t["title"]: t for t in json.load(response) if t["demo"]}

    def test_analysis(self):
        for _, name, bpm, _ in SONGS:
            with self.subTest(name=name):
                track = self.tracks[name]
                self.assertAlmostEqual(track["bpm"], bpm, delta=0.1)
                self.assertEqual(len(track["peaks"]), 720)
                self.assertRegex(track["key"], r"^([1-9]|1[0-2])[AB]$")
                beats = track["beats"]
                self.assertEqual(beats, sorted(set(beats)))
                self.assertTrue(set(track["bars"]).issubset(beats))
                sections = list(track["sections"].values())
                self.assertEqual(sections, sorted(set(sections)))

    def test_range(self):
        audio = BASE + "/api/audio/" + self.tracks[SONGS[0][1]]["id"]
        request = Request(audio, headers={"Range": "bytes=0-3"})
        with urlopen(request, timeout=10) as response:
            self.assertEqual(response.status, 206)
            self.assertTrue(response.headers["Content-Range"].startswith("bytes 0-3/"))
            self.assertEqual(response.read(), b"fLaC")
