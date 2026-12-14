"""
把本機解構好的歌發佈成部署網站讀得到的靜態檔案（A 負責）。前端讀法見 frontend/song/catalog.ts。

輸入：解構結果的 song.json，以及同一層的 stems/k{k}/{instrumental,vocals}.wav（pipeline 的輸出）。
輸出（預設到 public/songs/）：
  <out>/index.json                     首頁列表（同一個 id 會覆蓋）
  <out>/<id>/song.json                 SongData，音檔網址指向 <audio-base-url>/k{k}/{stem}.mp3
  <out>/<id>/k{k}/{instrumental,vocals}.mp3

用法（在 repo 根目錄）：
  backend/.venv/bin/python -m backend.songs.publish <song.json> --id plum --title "烏梅子醬" [--artist 李榮浩]
      [--out public/songs] [--audio-base-url https://<R2 網址>/songs/plum] [--bitrate 128k]

音檔放 public/：不用給 --audio-base-url（預設 /songs/<id>），MP3 跟著網站一起部署。
音檔放 R2：給 --audio-base-url，再把 <out>/<id>/k*/ 整個上傳到 R2 對應的路徑；MP3 不用 commit。
  R2 要設定 CORS 允許網站網域，播放器的 <audio> 也要設 crossOrigin，不然回音消除會收不到聲音。
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
from pathlib import Path
from typing import Optional

from ..contracts import KeyedStems, SongData, SongSummary

STEMS = ("instrumental", "vocals")
_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]*$")


def ffmpeg_exe() -> str:
    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except ImportError:
        exe = shutil.which("ffmpeg")
        if exe is None:
            raise RuntimeError("找不到 ffmpeg：請先 pip install imageio-ffmpeg")
        return exe


def to_mp3(src: Path, dest: Path, bitrate: str = "128k") -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    proc = subprocess.run(
        [ffmpeg_exe(), "-y", "-loglevel", "error", "-i", str(src), "-codec:a", "libmp3lame", "-b:a", bitrate, str(dest)],
        capture_output=True,
        text=True,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"ffmpeg 轉檔失敗（{src.name}）：{proc.stderr.strip()[-300:]}")


def publish(
    song_json: Path,
    song_id: str,
    title: str,
    out: Path,
    artist: Optional[str] = None,
    audio_base_url: Optional[str] = None,
    bitrate: str = "128k",
    stems_dir: Optional[Path] = None,
) -> SongData:
    if not _ID_RE.match(song_id):
        raise ValueError(f"id 只能用小寫英文、數字和 -：{song_id!r}")
    song = SongData.model_validate_json(song_json.read_text(encoding="utf-8"))
    stems_dir = stems_dir or song_json.parent / "stems"
    base = (audio_base_url or f"/songs/{song_id}").rstrip("/")
    dest = out / song_id

    keys = sorted(song.available_keys)
    for k in keys:
        for stem in STEMS:
            src = stems_dir / f"k{k}" / f"{stem}.wav"
            if not src.exists():
                raise FileNotFoundError(f"缺少音檔 {src}（先跑完整的解構，包含轉調）")
            to_mp3(src, dest / f"k{k}" / f"{stem}.mp3", bitrate)

    published = song.model_copy(
        update={
            "id": song_id,
            "title": title,
            "artist": artist,
            "stems": [
                KeyedStems(key_shift=k, instrumental=f"{base}/k{k}/instrumental.mp3", vocals=f"{base}/k{k}/vocals.mp3")
                for k in keys
            ],
        }
    )
    dest.mkdir(parents=True, exist_ok=True)
    (dest / "song.json").write_text(published.model_dump_json(by_alias=True), encoding="utf-8")
    _upsert_index(out / "index.json", published)
    return published


def _upsert_index(path: Path, song: SongData) -> None:
    entries = json.loads(path.read_text(encoding="utf-8")) if path.exists() else []
    summary = SongSummary(
        id=song.id, title=song.title, artist=song.artist, duration=song.duration, job_state="done", created_at=song.created_at
    ).model_dump(by_alias=True)
    entries = [e for e in entries if e.get("id") != song.id] + [summary]
    path.write_text(json.dumps(entries, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main(argv: Optional[list[str]] = None) -> int:
    ap = argparse.ArgumentParser(prog="python -m backend.songs.publish", description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("song_json", type=Path)
    ap.add_argument("--id", required=True, help="網址用的 id，例如 plum（小寫英文、數字、-）")
    ap.add_argument("--title", required=True)
    ap.add_argument("--artist")
    ap.add_argument("--out", type=Path, default=Path("public/songs"))
    ap.add_argument("--audio-base-url", help="音檔放 R2 時的網址前綴；預設 /songs/<id>")
    ap.add_argument("--bitrate", default="128k")
    args = ap.parse_args(argv)
    song = publish(args.song_json, args.id, args.title, args.out, args.artist, args.audio_base_url, args.bitrate)
    size = sum(f.stat().st_size for f in (args.out / song.id).rglob("*.mp3")) / 1024 / 1024
    print(f"已發佈 {song.title}（{song.id}）：{len(song.stems)} 個 key，MP3 共 {size:.1f} MB → {args.out / song.id}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
