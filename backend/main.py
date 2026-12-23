from contextlib import asynccontextmanager, closing
import hashlib
import json
import logging
from pathlib import Path
import re
import sqlite3
from threading import Event, Thread

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from .analysis import analyze

ROOT = Path(__file__).resolve().parents[1]
MUSIC = ROOT / "music"
DB = ROOT / "data/library.sqlite"
FORMATS = {".mp3": "audio/mpeg", ".wav": "audio/wav", ".flac": "audio/flac"}


def scan(db):
    existing = {row[0] for row in db.execute("SELECT id FROM tracks")}
    found = {}
    for path in sorted(MUSIC.rglob("*")):
        if (
            path.suffix.lower() not in FORMATS
            or not path.is_file()
            or not path.resolve().is_relative_to(MUSIC)
        ):
            continue
        stat = path.stat()
        uid = hashlib.sha256(
            f"{path}:{stat.st_size}:{stat.st_mtime_ns}".encode()
        ).hexdigest()[:24]
        found[uid] = path
    with db:
        db.executemany(
            "DELETE FROM tracks WHERE id=?", [(i,) for i in existing - found.keys()]
        )
    for uid, path in found.items():
        if uid in existing:
            continue
        try:
            meta = analyze(path)
        except Exception as exc:
            logging.exception("Analysis failed for %s", path)
            meta = {"error": str(exc)}
        artist, sep, title = re.sub(r"^\d+ ", "", path.stem).partition(" - ")
        meta.update(
            id=uid,
            artist=artist if sep else "Artista desconegut",
            title=title or artist,
            demo=path.parent == MUSIC / "demo",
        )
        with db:
            db.execute(
                "INSERT INTO tracks VALUES (?,?,?)", (uid, str(path), json.dumps(meta))
            )


def worker(stop):
    with closing(sqlite3.connect(DB)) as db:
        while not stop.is_set():
            try:
                scan(db)
            except Exception:
                logging.exception("Library scan failed")
            stop.wait(5)


@asynccontextmanager
async def lifespan(app):
    MUSIC.mkdir(exist_ok=True)
    DB.parent.mkdir(exist_ok=True)
    with closing(sqlite3.connect(DB)) as db:
        db.execute(
            "CREATE TABLE IF NOT EXISTS tracks(id TEXT PRIMARY KEY,path TEXT,meta TEXT)"
        )
    stop = Event()
    thread = Thread(target=worker, args=(stop,), daemon=True)
    thread.start()
    yield
    stop.set()
    thread.join(timeout=2)


app = FastAPI(lifespan=lifespan)


@app.get("/api/tracks")
def tracks():
    with closing(sqlite3.connect(DB)) as db:
        return [
            json.loads(row[0])
            for row in db.execute("SELECT meta FROM tracks ORDER BY path")
        ]


@app.api_route("/api/audio/{uid}", methods=["GET", "HEAD"])
def audio(uid: str):
    with closing(sqlite3.connect(DB)) as db:
        row = db.execute("SELECT path FROM tracks WHERE id=?", (uid,)).fetchone()
    if (
        not row
        or not (path := Path(row[0])).is_file()
        or not path.resolve().is_relative_to(MUSIC)
    ):
        raise HTTPException(404)
    return FileResponse(path, media_type=FORMATS[path.suffix.lower()])


dist = ROOT / "frontend/dist"
if dist.exists():
    app.mount("/", StaticFiles(directory=dist, html=True))
