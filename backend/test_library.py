"""Exercise local mutations only on synthetic audio and a temporary SQLite DB."""

import json
import sqlite3
import tempfile
import unittest
from contextlib import closing
from io import BytesIO
from pathlib import Path
from unittest.mock import patch
from urllib.parse import quote

import numpy as np
import soundfile as sf
from fastapi.testclient import TestClient

from . import library
from .main import app

ORIGIN = "http://127.0.0.1:8086"


class LocalLibraryTests(unittest.TestCase):
    def setUp(self):
        temp = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(
            patch.multiple(
                library, MUSIC=temp / "music", DB=temp / "data/library.sqlite"
            )
        )
        self.client = self.enterContext(
            TestClient(
                app,
                base_url=ORIGIN,
                client=("127.0.0.1", 44321),
                headers={"origin": ORIGIN},
            )
        )
        audio = BytesIO()
        signal = np.zeros(13 * 12000)
        signal[::6000] = 0.9
        sf.write(audio, signal, 12000, format="WAV")
        self.wav = audio.getvalue()

    def upload(self):
        response = self.client.post(
            "/api/local-upload",
            content=self.wav,
            headers={
                "X-Filename": quote("Artista - Cançó.wav"),
                "X-Folder": quote("Estiu"),
            },
        )
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def test_import_edit_move_and_trash(self):
        song = self.upload()
        self.assertEqual(
            (song["artist"], song["title"], song["folder"]),
            ("Artista", "Cançó", "Estiu"),
        )
        uid = song["id"]
        edit = {
            "action": "edit",
            "id": uid,
            "title": "Matí",
            "artist": "Maria",
            "folder": "Pop",
        }
        self.assertTrue(self.client.post("/api/library", json=edit).json()["ok"])
        self.assertTrue(
            self.client.post(
                "/api/library", json={"action": "move", "ids": [uid], "folder": ""}
            ).json()["ok"]
        )
        with closing(sqlite3.connect(library.DB)) as db:
            library.scan(db)
        self.assertEqual(
            self.client.get("/api/tracks").json(),
            [dict(song, artist="Maria", title="Matí", folder="")],
        )
        self.assertEqual(self.client.get("/api/audio/" + uid).content, self.wav)
        self.assertTrue(
            self.client.post(
                "/api/library", json={"action": "delete", "ids": [uid]}
            ).json()["ok"]
        )
        with closing(sqlite3.connect(library.DB)) as db:
            library.scan(db)
        self.assertEqual(self.client.get("/api/tracks").json(), [])
        self.assertEqual(self.client.get("/api/audio/" + uid).status_code, 404)
        trash = next((library.DB.parent / "trash").iterdir())
        self.assertEqual(next(trash.glob("*.wav")).read_bytes(), self.wav)
        info = json.loads((trash / "info.json").read_text(encoding="utf-8"))
        self.assertEqual(info["track"]["title"], "Matí")

    def test_invalid_upload_and_changes(self):
        headers = {"X-Filename": "invalid.wav"}
        with patch("backend.main.MAX_UPLOAD", 1024):
            oversized = self.client.post(
                "/api/local-upload", headers=headers, content=self.wav
            )
            self.assertEqual(oversized.status_code, 413)
        failed = self.client.post("/api/local-upload", headers=headers, content=b"bad")
        self.assertEqual(failed.status_code, 422)
        self.assertEqual(list(library.MUSIC.iterdir()), [])
        uid = self.upload()["id"]
        for folder in ("a/b", "a\\b", "x" * 81):
            response = self.client.post(
                "/api/library", json={"action": "move", "ids": [uid], "folder": folder}
            )
            self.assertEqual(response.status_code, 400)
        self.assertEqual(self.client.get("/api/tracks").json()[0]["folder"], "Estiu")

    def test_batch_move_and_partial_delete(self):
        ids = [self.upload()["id"] for _ in range(2)]
        change = {"action": "move", "ids": ids, "folder": "Festa"}
        response = self.client.post("/api/library", json=change)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [song["folder"] for song in self.client.get("/api/tracks").json()],
            ["Festa", "Festa"],
        )
        # A stale UI must never trash a replacement file at the same path.
        with closing(sqlite3.connect(library.DB)) as db:
            path = Path(
                db.execute("SELECT path FROM tracks WHERE id=?", (ids[0],)).fetchone()[
                    0
                ]
            )
        path.write_bytes(b"replacement")
        delete = self.client.post("/api/library", json={"action": "delete", "ids": ids})
        self.assertEqual(delete.status_code, 409)
        self.assertEqual(delete.json()["failed"], [ids[0]])
        self.assertEqual(path.read_bytes(), b"replacement")
        self.assertEqual(self.client.get("/api/audio/" + ids[1]).status_code, 404)

    def test_non_local_and_cross_origin_writes_denied(self):
        remote = TestClient(app, base_url=ORIGIN, client=("192.168.3.15", 44321))
        for route in ("/api/library", "/api/local-upload"):
            self.assertEqual(
                remote.post(route, headers={"Origin": ORIGIN}).status_code, 403
            )
            self.assertEqual(
                self.client.post(
                    route, headers={"Origin": "https://example.org"}
                ).status_code,
                403,
            )
            self.assertEqual(
                self.client.post(
                    route,
                    headers={"Host": "example.org", "Origin": "http://example.org"},
                ).status_code,
                403,
            )


if __name__ == "__main__":
    unittest.main()
