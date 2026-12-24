"""Disk-backed library, shared by the folder watcher and local editing API."""

import hashlib
import json
import logging
import re
import sqlite3
from contextlib import closing
from pathlib import Path
from threading import Lock
from uuid import uuid4

import soundfile as sf

from .analysis import analyze

ROOT = Path(__file__).resolve().parents[1]
MUSIC = ROOT / "music"
DB = ROOT / "data/library.sqlite"
FORMATS = {".mp3": "audio/mpeg", ".wav": "audio/wav", ".flac": "audio/flac"}
# Publish the file and SQLite entry together relative to the background scanner.
# Keep slow DSP work outside this lock.
_writes = Lock()
logger = logging.getLogger(__name__)


def track_id(path: Path) -> str:
    stat = path.stat()
    return hashlib.sha256(
        f"{path}:{stat.st_size}:{stat.st_mtime_ns}".encode()
    ).hexdigest()[:24]


def is_audio(path: Path) -> bool:
    return (
        path.suffix.lower() in FORMATS
        and path.is_file()
        and path.resolve().is_relative_to(MUSIC)
    )


def insert(db, path: Path, meta: dict, stem: str, folder: str = "") -> dict:
    artist, sep, title = re.sub(r"^\d+ ", "", stem).partition(" - ")
    meta.update(
        id=track_id(path),
        artist=artist if sep else "Artista desconegut",
        title=title or artist,
        folder=folder,
        demo=path.parent == MUSIC / "demo",
    )
    db.execute(
        "INSERT INTO tracks VALUES (?,?,?)", (meta["id"], str(path), json.dumps(meta))
    )
    return meta


def scan(db):
    with _writes, db:
        existing = {row[0] for row in db.execute("SELECT id FROM tracks")}
        found = {
            track_id(path): path for path in sorted(MUSIC.rglob("*")) if is_audio(path)
        }
        db.executemany(
            "DELETE FROM tracks WHERE id=?", [(i,) for i in existing - found.keys()]
        )
    for uid, path in found.items():
        if uid in existing:
            continue
        try:
            meta = analyze(path)
        except Exception as exc:
            logger.exception("Analysis failed for %s", path)
            meta = {"error": str(exc)}
        with _writes, db:
            if is_audio(path) and track_id(path) == uid:
                insert(db, path, meta, path.stem)


def worker(stop):
    with closing(sqlite3.connect(DB)) as db:
        while not stop.is_set():
            try:
                scan(db)
            except Exception:
                logger.exception("Library scan failed")
            stop.wait(5)


def field(value, *, folder=False):
    if not isinstance(value, str) or re.search(r"[\x00-\x1f\x7f]", value):
        raise ValueError("Text no vàlid.")
    value = value.strip()
    if folder:
        if len(value) > 80 or "/" in value or "\\" in value:
            raise ValueError("Nom de carpeta no vàlid.")
    elif not value or len(value) > 512:
        raise ValueError("Cal indicar un títol i un artista de fins a 512 caràcters.")
    return value


def import_audio(temp: Path, name: str, folder: str) -> dict:
    info = sf.info(temp)
    if info.channels > 2 or not 12 <= info.duration <= 900:
        raise ValueError("Cal àudio mono o estèreo de 12 segons a 15 minuts.")
    meta = analyze(temp)
    # The browser-provided name is display metadata only.
    path = temp.with_suffix(Path(name).suffix.lower())
    with _writes, closing(sqlite3.connect(DB)) as db:
        temp.rename(path)
        try:
            with db:
                return insert(db, path, meta, Path(name).stem, folder)
        except Exception:
            path.rename(temp)
            raise


def trash(path: Path, meta: dict):
    target = DB.parent / "trash" / uuid4().hex
    target.mkdir(parents=True)
    (target / "info.json").write_text(
        json.dumps(
            {"path": str(path.relative_to(MUSIC)), "track": meta},
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    path.rename(target / path.name)


def modify(data: dict) -> list[str]:
    """Apply validated changes and return IDs that could not be updated."""
    action = data.get("action")
    if action not in ("edit", "move", "delete"):
        raise ValueError("Acció no vàlida.")
    ids = [data.get("id")] if action == "edit" else data.get("ids")
    if (
        not isinstance(ids, list)
        or not ids
        or not all(
            isinstance(uid, str) and re.fullmatch(r"[a-f0-9]{24}", uid) for uid in ids
        )
    ):
        raise ValueError("Selecció no vàlida.")
    updates = {}
    if action != "delete":
        updates["folder"] = field(data.get("folder"), folder=True)
    if action == "edit":
        updates["title"] = field(data.get("title"))
        updates["artist"] = field(data.get("artist"))
        if "genre" in data:
            genre = data["genre"]
            if not isinstance(genre, str) or len(genre) > 80:
                raise ValueError("Estil no vàlid.")
            updates["genre"] = field(genre) if genre.strip() else ""

    failed = []
    with _writes, closing(sqlite3.connect(DB)) as db:
        for uid in dict.fromkeys(ids):
            row = db.execute(
                "SELECT path,meta FROM tracks WHERE id=?", (uid,)
            ).fetchone()
            if not row:
                failed.append(uid)
                continue
            path, meta = Path(row[0]), json.loads(row[1])
            try:
                if not is_audio(path) or track_id(path) != uid:
                    failed.append(uid)
                    continue
                with db:
                    if action == "delete":
                        trash(path, meta)
                        db.execute("DELETE FROM tracks WHERE id=?", (uid,))
                    else:
                        meta.update(updates)
                        db.execute(
                            "UPDATE tracks SET meta=? WHERE id=?",
                            (json.dumps(meta), uid),
                        )
            except (OSError, sqlite3.Error):
                logger.exception("Cannot update local track %s", uid)
                failed.append(uid)
    return failed
