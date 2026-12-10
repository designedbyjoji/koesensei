"""
逐字歌詞時間對齊（A 負責）：把人聲音檔和歌詞對起來，算出每個字的 start／end／targetHz。

流程：
- 有使用者歌詞：整份歌詞當成一段，用 WhisperX 的強制對齊（wav2vec2）找出每個字的時間。
- 沒有歌詞：先用 WhisperX 轉錄（language="zh"），每個轉錄段落當一句，再做同樣的對齊。
- 對不到時間的字（標點以外的英文、數字、罕見字）用前後字的時間內插補上。
- 每個字的 targetHz = 該字時間範圍內原曲音高（原調）的中位數；沒有有效音高就是 None。

注意：WhisperX 的中文對齊模型是簡體字表，所以繁體字先逐字轉成簡體再對齊，結果仍顯示原本的字。

環境變數：
- KOE_WHISPER_MODEL：沒貼歌詞時用來轉錄的模型（預設 large-v3-turbo；電腦慢可改 small、medium）。
- KOE_ALIGN_DEVICE：cpu（預設）或 cuda。

這個檔案上半部是純函式（不需要 WhisperX，有單元測試）；下半部才真的呼叫 WhisperX。
"""
from __future__ import annotations

import os
import re
import statistics
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Optional

from ..contracts import LyricLine, LyricWord, PitchCurve

ProgressFn = Callable[[float], None]

SAMPLE_RATE = 16_000
MIN_WORD_SECONDS = 0.05

# 一個 token = 一個中日韓字，或一串連續的英數字（例如 "baby"、"2024"）。其他（標點、空白）略過。
_TOKEN_RE = re.compile(r"[㐀-䶿一-鿿豈-﫿぀-ヿ가-힯]|[A-Za-z0-9']+")
# 歌詞裡常見的段落標記，例如 [副歌]、【主歌】
_TAG_RE = re.compile(r"\[[^\]]*\]|【[^】]*】")


# ---------------------------------------------------------------- 純函式
def parse_lyrics(text: str) -> list[list[str]]:
    """把使用者貼的歌詞切成「句 → 字」。空行與只有標記／標點的行會被略過。"""
    lines: list[list[str]] = []
    for raw in text.splitlines():
        tokens = tokenize(_TAG_RE.sub("", raw))
        if tokens:
            lines.append(tokens)
    return lines


def tokenize(text: str) -> list[str]:
    return _TOKEN_RE.findall(text)


def target_hz(reference: PitchCurve, start: float, end: float) -> Optional[float]:
    """[start, end] 之間有效音高的中位數（原調 Hz），沒有就 None。"""
    hop = reference.hop_seconds
    first = max(0, int((start - reference.start_time) / hop + 0.5))
    last = min(len(reference.hz) - 1, int((end - reference.start_time) / hop + 0.5))
    voiced = [h for h in reference.hz[first : last + 1] if h]
    if not voiced:
        return None
    return round(statistics.median(voiced), 2)


def fill_missing_times(
    times: list[Optional[tuple[float, float]]], span_start: float, span_end: float
) -> list[tuple[float, float]]:
    """
    補上對不到時間的字：夾在兩個已知字之間就平均分配中間的空檔；在頭尾就貼著
    span 的邊界分配。全部都對不到時，整個 span 平均分配。結果保證遞增、不重疊。
    """
    n = len(times)
    if n == 0:
        return []
    out: list[Optional[tuple[float, float]]] = list(times)
    i = 0
    while i < n:
        if out[i] is not None:
            i += 1
            continue
        j = i
        while j < n and out[j] is None:
            j += 1
        lo = out[i - 1][1] if i > 0 else span_start  # type: ignore[index]
        hi = out[j][0] if j < n else span_end  # type: ignore[index]
        if hi < lo:
            hi = lo
        step = (hi - lo) / (j - i)
        for k in range(i, j):
            out[k] = (lo + step * (k - i), lo + step * (k - i + 1))
        i = j

    result: list[tuple[float, float]] = []
    prev_end = span_start
    for s, e in out:  # type: ignore[misc]
        s = max(s, prev_end)
        e = max(e, s + MIN_WORD_SECONDS)
        result.append((round(s, 3), round(e, 3)))
        prev_end = e
    return result


def match_char_times(
    chars: list[str], aligned_words: list[dict]
) -> list[Optional[tuple[float, float]]]:
    """
    把 WhisperX 回傳的逐字結果（[{word, start?, end?}, ...]，依序排列）對回我們送進去的字。
    依順序比對文字（不分大小寫）；WhisperX 多出或少掉的字會被略過，對不到的字回傳 None。
    """
    result: list[Optional[tuple[float, float]]] = [None] * len(chars)
    pos = 0
    for w in aligned_words:
        text = str(w.get("word", "")).strip().lower()
        if not text:
            continue
        k = pos
        while k < len(chars) and chars[k].lower() != text:
            k += 1
        if k >= len(chars) or k - pos > 3:  # 找太遠代表對錯了，跳過這個字
            continue
        if "start" in w and "end" in w and w["start"] is not None and w["end"] is not None:
            result[k] = (float(w["start"]), float(w["end"]))
        pos = k + 1
    return result


@dataclass
class _Token:
    text: str  # 顯示用的字（使用者原本的字／轉成繁體的字）
    chars: list[str]  # 送去對齊的字元（簡體、小寫）


def build_lines(
    lines: list[list[_Token]],
    char_times: list[Optional[tuple[float, float]]],
    reference: PitchCurve,
    span_start: float,
    span_end: float,
) -> list[LyricLine]:
    """把逐字元的時間組回「句 → 字」，補上缺的時間並算 targetHz。char_times 依所有字元攤平的順序排列。"""
    # 每個 token 的時間 = 它所有字元的最早 start 到最晚 end
    token_times: list[Optional[tuple[float, float]]] = []
    idx = 0
    for line in lines:
        for tok in line:
            known = [t for t in char_times[idx : idx + len(tok.chars)] if t is not None]
            token_times.append((min(t[0] for t in known), max(t[1] for t in known)) if known else None)
            idx += len(tok.chars)

    filled = fill_missing_times(token_times, span_start, span_end)
    out: list[LyricLine] = []
    t = 0
    for i, line in enumerate(lines):
        words = []
        for tok in line:
            s, e = filled[t]
            words.append(LyricWord(text=tok.text, start=s, end=e, target_hz=target_hz(reference, s, e)))
            t += 1
        out.append(
            LyricLine(index=i, section_id="", start=words[0].start, end=words[-1].end, words=words)
        )
    return out


# ---------------------------------------------------------------- 繁簡轉換
def _converter(config: str):
    try:
        import opencc  # opencc-python-reimplemented

        return opencc.OpenCC(config)
    except ImportError:  # 沒裝就不轉換（繁體字可能對不到時間，會用內插補上）
        return None


def to_align_chars(token: str, t2s) -> list[str]:
    """把一個 token 拆成送去對齊的字元：中文逐字轉簡體（保證一對一），英數字拆成小寫字母。"""
    chars = []
    for ch in token:
        if t2s is not None and not ch.isascii():
            conv = t2s.convert(ch)
            ch = conv if len(conv) == 1 else ch
        chars.append(ch.lower())
    return chars


# ---------------------------------------------------------------- WhisperX
def _device() -> str:
    return os.environ.get("KOE_ALIGN_DEVICE", "cpu")


def _load_audio(path: Path):
    import librosa

    audio, _ = librosa.load(str(path), sr=SAMPLE_RATE, mono=True)
    return audio.astype("float32")


def _transcribe(audio, progress: ProgressFn) -> list[dict]:
    import whisperx

    model_name = os.environ.get("KOE_WHISPER_MODEL", "large-v3-turbo")
    device = _device()
    model = whisperx.load_model(
        model_name, device, compute_type="float16" if device == "cuda" else "int8", language="zh"
    )
    progress(0.1)
    result = model.transcribe(audio, batch_size=8, language="zh")
    progress(0.5)
    return [s for s in result["segments"] if tokenize(s.get("text", ""))]


def _force_align(audio, segments: list[dict]) -> list[dict]:
    """segments：[{start, end, text}]。回傳 WhisperX 攤平的逐字結果 word_segments。"""
    import whisperx

    device = _device()
    model, metadata = whisperx.load_align_model(language_code="zh", device=device)
    aligned = whisperx.align(segments, model, metadata, audio, device, return_char_alignments=False)
    return aligned.get("word_segments", [])


def align_lyrics(
    vocals: Path,
    lyrics: Optional[str],
    reference: PitchCurve,
    progress: Optional[ProgressFn] = None,
) -> list[LyricLine]:
    progress = progress or (lambda p: None)
    audio = _load_audio(vocals)
    duration = len(audio) / SAMPLE_RATE
    t2s = _converter("t2s")
    progress(0.05)

    lines: list[list[_Token]]
    segments: list[dict]
    user_lines = parse_lyrics(lyrics) if lyrics and lyrics.strip() else []
    if user_lines:
        lines = [[_Token(tok, to_align_chars(tok, t2s)) for tok in line] for line in user_lines]
        text = "".join(ch for line in lines for tok in line for ch in tok.chars)
        segments = [{"start": 0.0, "end": duration, "text": text}]
        progress(0.2)
    else:
        segments = _transcribe(audio, progress)
        s2t = _converter("s2tw")
        lines = []
        for seg in segments:
            raw = tokenize(seg["text"])
            shown = tokenize(s2t.convert(seg["text"])) if s2t is not None else raw
            if len(shown) != len(raw):
                shown = raw
            lines.append([_Token(disp, to_align_chars(tok, t2s)) for tok, disp in zip(raw, shown)])
        segments = [
            {"start": seg["start"], "end": seg["end"], "text": "".join(c for tok in line for c in tok.chars)}
            for seg, line in zip(segments, lines)
        ]

    if not lines:
        return []

    words = _force_align(audio, segments)
    progress(0.9)
    chars = [ch for line in lines for tok in line for ch in tok.chars]
    char_times = match_char_times(chars, words)
    result = build_lines(lines, char_times, reference, 0.0, duration)
    progress(1.0)
    return result
