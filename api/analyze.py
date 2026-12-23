"""Analyze a completed private upload without forwarding audio through the client."""
import hashlib
import hmac
from io import BytesIO
import json
import os
import re
import time

from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel, Field
from vercel.blob import sync as blob

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)


class Upload(BaseModel):
    id: str = Field(pattern=r"^[a-f0-9-]{36}\.(mp3|wav|flac)$")
    name: str = Field(min_length=1, max_length=512)
    folder: str = Field(default="", max_length=80, pattern=r"^[^/\\\x00-\x1f\x7f]*$")


@app.post("/api/analyze")
def analyze_upload(upload: Upload, request: Request):
    key = os.getenv("DJ_PASSWORD_HASH")
    expires, _, mac = request.cookies.get("dj", "").partition(".")
    if not key or not re.fullmatch(r"[0-9]{13}", expires) or int(expires) <= time.time()*1000:
        raise HTTPException(401)
    signature = hmac.new(key.encode(), expires.encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(mac.encode(), signature.encode()):
        raise HTTPException(401)

    from backend.analysis import analyze
    import soundfile as sf

    path = "music/" + upload.id
    audio = BytesIO(blob.get_blob(path, access="private").body)
    try:
        info = sf.info(audio)
        if info.duration > 900 or info.channels > 2:
            raise ValueError()
        audio.seek(0)
        meta = analyze(audio)
    except (ValueError, sf.SoundFileError):
        blob.delete_blob(path)
        raise HTTPException(422, "Cal àudio mono o estèreo de 12 segons a 15 minuts")
    name = upload.name.rsplit(".", 1)[0]
    artist, sep, title = name.partition(" - ")
    meta.update(id=upload.id, folder=upload.folder.strip(), artist=artist if sep else "Artista desconegut",
                title=title or artist, demo=False)
    blob.put_blob("tracks/" + upload.id + ".json", json.dumps(meta).encode(),
                  access="private", content_type="application/json")
    return meta
