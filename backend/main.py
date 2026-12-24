import json
import sqlite3
from contextlib import asynccontextmanager, closing
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import Event, Thread
from urllib.parse import unquote, urlencode
from urllib.request import urlopen

import soundfile as sf
from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from . import library

MAX_UPLOAD = 100 * 1024 * 1024


@asynccontextmanager
async def lifespan(app):
    library.MUSIC.mkdir(exist_ok=True)
    library.DB.parent.mkdir(exist_ok=True)
    with closing(sqlite3.connect(library.DB)) as db:
        db.execute(
            "CREATE TABLE IF NOT EXISTS tracks(id TEXT PRIMARY KEY,path TEXT,meta TEXT)"
        )
    stop = Event()
    thread = Thread(target=library.worker, args=(stop,), daemon=True)
    thread.start()
    try:
        yield
    finally:
        stop.set()
        thread.join(timeout=2)


app = FastAPI(lifespan=lifespan)


@app.get("/api/artist")
def portrait(name: str):
    if not 1 <= len(name.strip()) <= 160:
        raise HTTPException(400)
    query = urlencode({"q": name, "limit": 5})
    try:
        with urlopen("https://api.deezer.com/search/artist?" + query, timeout=5) as response:
            for artist in json.load(response).get("data", []):
                if artist["name"].casefold() == name.strip().casefold():
                    return {"url": artist.get("picture_medium", "")}
    except (OSError, ValueError, KeyError):
        pass
    return {"url": ""}


@app.get("/api/tracks")
def tracks():
    with closing(sqlite3.connect(library.DB)) as db:
        return [
            json.loads(row[0])
            for row in db.execute(
                "SELECT json_remove(meta, '$.lyrics') FROM tracks ORDER BY path"
            )
        ]


@app.api_route("/api/audio/{uid}", methods=["GET", "HEAD"])
def audio(uid: str):
    with closing(sqlite3.connect(library.DB)) as db:
        row = db.execute("SELECT path FROM tracks WHERE id=?", (uid,)).fetchone()
    if not row or not library.is_audio(path := Path(row[0])):
        raise HTTPException(404)
    return FileResponse(path, media_type=library.FORMATS[path.suffix.lower()])


def can_write(request: Request) -> bool:
    # Even on LAN deployments, only the local browser can change disk contents.
    return bool(
        request.client
        and request.client.host in {"127.0.0.1", "::1"}
        and request.url.hostname in {"localhost", "127.0.0.1", "::1"}
        and request.headers.get("origin")
        == f"{request.url.scheme}://{request.headers['host']}"
    )


def error(status: int, message: str, **extra):
    return JSONResponse({"ok": False, "error": message, **extra}, status_code=status)


@app.post("/api/library")
async def update_library(request: Request):
    if not can_write(request):
        return error(403, "Obre l’aplicació a localhost per modificar la biblioteca.")
    if (
        request.headers.get("content-type", "").split(";")[0].lower()
        != "application/json"
    ):
        return error(415, "Cal enviar JSON.")
    try:
        data = await request.json()
        if not isinstance(data, dict):
            return error(400, "Petició no vàlida.")
        failed = await run_in_threadpool(library.modify, data)
    except ValueError:
        return error(400, "Revisa la selecció i les dades de la pista.")
    if failed:
        return error(409, "No s’han pogut modificar totes les pistes.", failed=failed)
    return {"ok": True}


@app.post("/api/local-upload")
async def local_upload(request: Request):
    if not can_write(request):
        return error(403, "Obre l’aplicació a localhost per pujar música.")
    name = unquote(request.headers.get("x-filename", ""))
    if Path(name).suffix.lower() not in library.FORMATS:
        return error(400, "Tria un fitxer MP3, WAV o FLAC.")
    try:
        library.field(name)
        folder = library.field(
            unquote(request.headers.get("x-folder", "")), folder=True
        )
    except ValueError as exc:
        return error(400, str(exc))

    # Keep incomplete uploads invisible to the watcher until analysis succeeds.
    try:
        with NamedTemporaryFile(
            dir=library.MUSIC, suffix=".part", delete_on_close=False
        ) as temp:
            async for chunk in request.stream():
                if temp.tell() + len(chunk) > MAX_UPLOAD:
                    return error(413, "El fitxer supera els 100 MiB.")
                await run_in_threadpool(temp.write, chunk)
            temp.close()
            return await run_in_threadpool(
                library.import_audio, Path(temp.name), name, folder
            )
    except (ValueError, sf.SoundFileError):
        return error(422, "Cal àudio mono o estèreo de 12 segons a 15 minuts.")


@app.post("/api/enrich")
def enrich(request: Request, data: dict):
    if not can_write(request):
        raise HTTPException(403)
    ai, uid = data.get("ai"), data.get("id")
    if not isinstance(ai, dict) or not isinstance(uid, str):
        raise HTTPException(400)
    voice = ai.get("voice")
    if (
        ai.get("model") != "effnet-voice-v1"
        or not isinstance(voice, list)
        or not 1 <= len(voice) <= 451
        or any(type(n) is not int or not 0 <= n <= 100 for n in voice)
    ):
        raise HTTPException(400)
    with closing(sqlite3.connect(library.DB)) as db, db:
        result = db.execute(
            "UPDATE tracks SET meta=json_set(meta,'$.ai',json(?)) WHERE id=?",
            (json.dumps({"model": ai["model"], "voice": voice}), uid),
        )
        if not result.rowcount:
            raise HTTPException(404)
    return {"ok": True}


@app.get("/api/lyrics")
def lyrics(id: str):
    with closing(sqlite3.connect(library.DB)) as db:
        row = db.execute(
            "SELECT json_extract(meta,'$.lyrics') FROM tracks WHERE id=?", (id,)
        ).fetchone()
        return json.loads(row[0]) if row and row[0] else None


@app.post("/api/lyrics")
def save_lyrics(request: Request, data: dict):
    if not can_write(request):
        raise HTTPException(403)
    lines = data.get("lines")
    if (
        not isinstance(data.get("id"), str)
        or data.get("source") != "lrc"
        or not isinstance(lines, list)
        or not 1 <= len(lines) <= 600
    ):
        raise HTTPException(400)
    last = -1
    for line in lines:
        if not isinstance(line, list) or len(line) != 3:
            raise HTTPException(400)
        start, end, text = line
        if (
            type(start) not in (int, float)
            or type(end) not in (int, float)
            or not 0 <= start < end <= 902
            or start <= last
            or not isinstance(text, str)
            or not 1 <= len(text.strip()) <= 240
        ):
            raise HTTPException(400)
        last = start
    with closing(sqlite3.connect(library.DB)) as db, db:
        result = db.execute(
            "UPDATE tracks SET meta=json_set(meta,'$.lyrics',json(?)) WHERE id=?",
            (json.dumps({"source": "lrc", "lines": lines}), data["id"]),
        )
        if not result.rowcount:
            raise HTTPException(404)
    return {"ok": True}


dist = library.ROOT / "frontend/dist"
if dist.exists():

    @app.get("/biblioteca")
    def library_page():
        return FileResponse(dist / "index.html")

    app.mount("/", StaticFiles(directory=dist, html=True))
