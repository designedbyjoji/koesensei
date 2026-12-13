"""
唱完後的「精確版」評分（C 負責）。前端的即時簡化版在 frontend/coach/scoring.ts，
兩邊要用同一套規則：容許範圍、八度折疊、達標門檻。

輸入：SongData（原調）、SingingSession、使用者音高曲線（錄音時間軸）
輸出：AnalysisResult（使用者曲線已換到歌曲時間軸）
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Optional

import numpy as np

from ..contracts import (
    AnalysisResult,
    Issue,
    LyricLine,
    LyricWord,
    PitchCurve,
    ScoringMode,
    Section,
    SectionScore,
    SingingSession,
    SongData,
    TimeRange,
)

# 音準容許範圍（音分）
TOLERANCE_CENTS: dict[str, float] = {"training": 50.0, "casual": 100.0}
# (已達標, 接近) 門檻
PASS_THRESHOLDS: dict[str, tuple[float, float]] = {"training": (85.0, 70.0), "casual": (75.0, 60.0)}
# 字頭字尾各裁掉多少秒再算命中（避開咬字、換氣造成的邊界誤差）
EDGE_TRIM = 0.04
ONSET_WINDOW = 0.35
TIMING_THRESHOLD = 0.08
LONG_NOTE_SECONDS = 0.8
UNSTABLE_DROP_CENTS = 35.0
PITCH_ISSUE_CENTS = 50.0
MAX_ISSUES = 5
# 同一段同方向偏差的字數 >= 這個數就合併成整段的重點
SECTION_GROUP_MIN = 3
# 合併後，比整段平均再差多少音分的字仍單獨列出
WORD_STANDOUT_CENTS = 15.0


def fold_cents(cents: np.ndarray) -> np.ndarray:
    """把音分差折到 [-600, 600)，唱低／高八度不算錯。"""
    return np.mod(cents + 600.0, 1200.0) - 600.0


def to_song_time(curve: PitchCurve, session: SingingSession) -> PitchCurve:
    """songTime = range.start + (recTime - latencyOffset) * playbackRate"""
    rate = session.playback_rate
    return PitchCurve(
        hop_seconds=curve.hop_seconds * rate,
        start_time=session.range.start + (curve.start_time - session.latency_offset) * rate,
        hz=list(curve.hz),
    )


@dataclass
class _Track:
    times: np.ndarray
    hz: np.ndarray  # nan = 無聲

    @classmethod
    def from_curve(cls, curve: PitchCurve) -> "_Track":
        n = len(curve.hz)
        times = curve.start_time + np.arange(n) * curve.hop_seconds
        hz = np.array([np.nan if v is None else float(v) for v in curve.hz], dtype=float)
        return cls(times, hz)

    def window(self, start: float, end: float) -> tuple[np.ndarray, np.ndarray]:
        m = (self.times >= start) & (self.times < end)
        return self.times[m], self.hz[m]


@dataclass
class _WordStat:
    line: LyricLine
    word_index: int
    word: LyricWord
    target_hz: float
    expected: int = 0
    voiced: int = 0
    hits: int = 0
    mean_cents: Optional[float] = None
    drop_cents: Optional[float] = None  # 長音後半 - 前半（負值 = 往下掉）

    @property
    def coverage(self) -> float:
        return self.voiced / self.expected if self.expected else 0.0


@dataclass
class _Candidate:
    severity: float
    issue: dict = field(default_factory=dict)


def _target_hz(word: LyricWord, ref: _Track, key_shift: int) -> Optional[float]:
    base = word.target_hz
    if base is None:
        _, hz = ref.window(word.start, word.end)
        hz = hz[~np.isnan(hz)]
        if len(hz) == 0:
            return None
        base = float(np.median(hz))
    return base * 2.0 ** (key_shift / 12.0)


def _reached_lines(song: SongData, session: SingingSession, user: _Track) -> set[int]:
    """只保留錄音最後一個音高樣本已抵達的完整歌詞句子。"""
    reached = float(user.times[-1]) if len(user.times) else session.range.start
    cutoff = min(session.range.end, reached)
    return {
        line.index
        for line in song.lines
        if line.start >= session.range.start - 1e-6
        and line.end <= cutoff + 1e-6
    }



def _word_stats(
    song: SongData,
    session: SingingSession,
    user: _Track,
    ref: _Track,
    eligible_lines: set[int],
) -> list[_WordStat]:
    
    tol = TOLERANCE_CENTS[session.mode]
    hop = user.times[1] - user.times[0] if len(user.times) > 1 else 0.02
    stats: list[_WordStat] = []
    for line in song.lines:
        if line.index not in eligible_lines:
            continue
        for wi, word in enumerate(line.words):
            if word.start < session.range.start - 1e-6 or word.end > session.range.end + 1e-6:
                continue
            target = _target_hz(word, ref, session.key_shift)
            if target is None:
                continue
            st = _WordStat(line=line, word_index=wi, word=word, target_hz=target)
            start, end = word.start + EDGE_TRIM, word.end - EDGE_TRIM
            st.expected = max(1, int(round((end - start) / hop)))
            t, hz = user.window(start, end)
            voiced = ~np.isnan(hz)
            st.voiced = min(int(voiced.sum()), st.expected)
            if st.voiced:
                cents = fold_cents(1200.0 * np.log2(hz[voiced] / target))
                st.hits = min(int((np.abs(cents) <= tol).sum()), st.expected)
                if st.voiced >= 3:
                    st.mean_cents = float(np.mean(cents))
                if word.end - word.start >= LONG_NOTE_SECONDS:
                    mid = (start + end) / 2
                    tv = t[voiced]
                    first, second = cents[tv < mid], cents[tv >= mid]
                    if len(first) >= 5 and len(second) >= 5:
                        st.drop_cents = float(np.median(second) - np.median(first))
            stats.append(st)
    return stats


def _line_onsets(
    song: SongData,
    session: SingingSession,
    user: _Track,
    eligible_lines: set[int],
) -> dict[int, float]:
    out: dict[int, float] = {}
    prev_end = -1e9

    for line in sorted(song.lines, key=lambda l: l.start):
        if line.end <= session.range.start + 1e-6:
            prev_end = line.end
            continue
        if line.index not in eligible_lines:
            continue

        # 不要把上一句的尾音當成這句的起唱
        window_start = max(line.start - ONSET_WINDOW, prev_end + 0.05)
        prev_end = line.end

        t, hz = user.window(window_start, line.start + ONSET_WINDOW)

        for i in range(1, len(t)):
            # 必須是無音高轉為有音高
            if not np.isnan(hz[i - 1]) or np.isnan(hz[i]):
                continue

            # 候選起唱點後 0.10 秒內確認音高是否持續
            voiced_count = 0
            consecutive_voiced = 0
            max_consecutive_voiced = 0

            for j in range(i, len(t)):
                if t[j] - t[i] > 0.10:
                    break

                if not np.isnan(hz[j]):
                    voiced_count += 1
                    consecutive_voiced += 1
                    max_consecutive_voiced = max(
                        max_consecutive_voiced,
                        consecutive_voiced,
                    )
                else:
                    consecutive_voiced = 0

            # 至少 3 筆有音高，且至少連續 2 筆
            if voiced_count >= 3 and max_consecutive_voiced >= 2:
                out[line.index] = float(t[i] - line.start)
                break

    return out


def _timing_label(offset: float) -> str:
    if offset < -TIMING_THRESHOLD:
        return "early"
    if offset > TIMING_THRESHOLD:
        return "late"
    return "onTime"


def _pass_state(score: float, mode: ScoringMode) -> str:
    passed, close = PASS_THRESHOLDS[mode]
    return "pass" if score >= passed else "close" if score >= close else "fail"


def _confidence(coverage: float, voiced: int) -> str:
    if coverage >= 0.7 and voiced >= 10:
        return "high"
    if coverage >= 0.4:
        return "medium"
    return "low"


def _line_no_in_section(song: SongData, line: LyricLine) -> int:
    same = [l.index for l in song.lines if l.section_id == line.section_id]
    return same.index(line.index) + 1


def _prev_word(song: SongData, st: _WordStat) -> Optional[LyricWord]:
    if st.word_index > 0:
        return st.line.words[st.word_index - 1]
    prev_lines = [l for l in song.lines if l.index == st.line.index - 1]
    return prev_lines[0].words[-1] if prev_lines and prev_lines[0].words else None


def _pitch_issue(song: SongData, sections: dict[str, Section], st: _WordStat) -> _Candidate:
    assert st.mean_cents is not None
    flat = st.mean_cents < 0
    cents = abs(round(st.mean_cents))
    label = sections[st.line.section_id].label if st.line.section_id in sections else "這段"
    n = _line_no_in_section(song, st.line)
    title = f"{label}第 {n} 句「{st.word.text}」平均{'偏低' if flat else '偏高'} {cents} 音分"
    prev = _prev_word(song, st)
    jump = (
        12 * np.log2(st.word.target_hz / prev.target_hz)
        if prev is not None and prev.target_hz and st.word.target_hz
        else 0.0
    )
    if flat and jump >= 3:
        detail = f"從「{prev.text}」到「{st.word.text}」要往上跳，你通常沒跳到位。"  # type: ignore[union-attr]
    elif flat:
        detail = "這個字比原曲低一點，唱的時候想像聲音再往上提一點。"
    elif jump <= -3:
        detail = f"從「{prev.text}」到「{st.word.text}」要往下走，你下得不夠多。"  # type: ignore[union-attr]
    else:
        detail = "這個字比原曲高一點，放輕鬆、不要太用力推。"
    return _Candidate(
        severity=abs(st.mean_cents) * st.coverage,
        issue=dict(
            kind="flat" if flat else "sharp",
            section_id=st.line.section_id,
            line_index=st.line.index,
            word_index=st.word_index,
            title=title,
            detail=detail,
            cents_offset=float(round(st.mean_cents)),
            confidence=_confidence(st.coverage, st.voiced),
            compare_range=TimeRange(start=st.line.start, end=st.line.end),
        ),
    )


def analyze(
    song: SongData,
    session: SingingSession,
    user_curve: PitchCurve,
    *,
    analysis_id: Optional[str] = None,
    created_at: Optional[str] = None,
) -> AnalysisResult:
    """user_curve 是錄音時間軸（從錄音開頭算起）的音高曲線。結果只依輸入決定（created_at 除外）。"""
    mode = session.mode
    song_curve = to_song_time(user_curve, session)
    user = _Track.from_curve(song_curve)
    ref = _Track.from_curve(song.reference_pitch)
    sections = {s.id: s for s in song.sections}

    eligible_lines = _reached_lines(song, session, user)
    stats = _word_stats(song, session, user, ref, eligible_lines)
    onsets = _line_onsets(song, session, user, eligible_lines)

    # ---- 分段分數
    section_ids = [s.id for s in song.sections if any(st.line.section_id == s.id for st in stats)]
    section_scores: list[SectionScore] = []
    for sid in section_ids:
        ss = [st for st in stats if st.line.section_id == sid]
        expected = sum(st.expected for st in ss)
        score = round(100.0 * sum(st.hits for st in ss) / expected) if expected else 0
        section_scores.append(SectionScore(section_id=sid, score=float(score), state=_pass_state(score, mode)))

    total_expected = sum(st.expected for st in stats)
    total_hits = sum(st.hits for st in stats)
    hit_rate = total_hits / total_expected if total_expected else 0.0
    timing_offset = float(np.median(list(onsets.values()))) if onsets else 0.0

    # ---- 重點
    candidates: list[_Candidate] = []
    pitch_words = [
        st for st in stats
        if st.mean_cents is not None and st.voiced >= 5 and st.coverage >= 0.4 and abs(st.mean_cents) >= PITCH_ISSUE_CENTS
    ]
    for sid in section_ids:
        for flat in (True, False):
            group = [st for st in pitch_words if st.line.section_id == sid and (st.mean_cents < 0) == flat]  # type: ignore[operator]
            if len(group) < SECTION_GROUP_MIN:
                candidates.extend(_pitch_issue(song, sections, st) for st in group)
                continue
            # 同一段很多字都偏同一邊 → 合併成一個整段的重點，只另外列出明顯更糟的字
            mean = float(np.mean([st.mean_cents for st in group]))
            coverage = float(np.mean([st.coverage for st in group]))
            first = group[0]
            candidates.append(
                _Candidate(
                    severity=abs(mean) * coverage + 3 * (len(group) - 1),
                    issue=dict(
                        kind="flat" if flat else "sharp",
                        section_id=sid,
                        line_index=first.line.index,
                        word_index=None,
                        title=f"{sections[sid].label}整段平均{'偏低' if flat else '偏高'} {abs(round(mean))} 音分（{len(group)} 個字）",
                        detail=(
                            "整段都唱得比原曲低一點，可能是這段對你來說偏高，可以試試降一個 key。"
                            if flat
                            else "整段都唱得比原曲高一點，放輕鬆、不要太用力推。"
                        ),
                        cents_offset=float(round(mean)),
                        confidence=_confidence(coverage, sum(st.voiced for st in group)),
                        compare_range=TimeRange(start=first.line.start, end=group[-1].line.end),
                    ),
                )
            )
            candidates.extend(
                _pitch_issue(song, sections, st) for st in group if abs(st.mean_cents) >= abs(mean) + WORD_STANDOUT_CENTS  # type: ignore[arg-type]
            )

    for sid in section_ids:
        drops = [st for st in stats if st.line.section_id == sid and st.drop_cents is not None and st.drop_cents < -UNSTABLE_DROP_CENTS]
        if drops:
            mean_drop = float(np.mean([st.drop_cents for st in drops]))
            first = drops[0]
            candidates.append(
                _Candidate(
                    severity=abs(mean_drop) * 0.5 + 5 * (len(drops) - 1),
                    issue=dict(
                        kind="unstable",
                        section_id=sid,
                        line_index=first.line.index,
                        word_index=first.word_index,
                        title=f"{sections[sid].label} 長音結尾往下掉（{len(drops)} 處）",
                        detail="氣不夠時音會掉，試著撐到最後一拍。",
                        cents_offset=float(round(mean_drop)),
                        confidence="high" if abs(mean_drop) > 60 and first.coverage >= 0.7 else "medium",
                        compare_range=TimeRange(start=first.line.start, end=first.line.end),
                    ),
                )
            )

        sec_lines = [l for l in song.lines if l.section_id == sid and l.index in onsets]
        if sec_lines:
            offset = float(np.mean([onsets[l.index] for l in sec_lines]))
            label = _timing_label(offset)
            if label != "onTime":
                early = label == "early"
                candidates.append(
                    _Candidate(
                        severity=abs(offset) * 200,
                        issue=dict(
                            kind=label,
                            section_id=sid,
                            line_index=sec_lines[0].index,
                            word_index=None,
                            title=f"{sections[sid].label}進拍{'稍早' if early else '稍晚'}",
                            detail=(
                                "每句開頭比原曲早一點進來，可以聽完伴奏的鼓點再唱。"
                                if early
                                else "每句開頭比原曲晚一點，可以提早吸氣、準備好再進。"
                            ),
                            cents_offset=None,
                            confidence="medium" if len(sec_lines) >= 2 else "low",
                            compare_range=TimeRange(start=sec_lines[0].start, end=sec_lines[0].end),
                        ),
                    )
                )

    candidates.sort(key=lambda c: (-round(c.severity, 6), c.issue["line_index"], c.issue["word_index"] if c.issue["word_index"] is not None else -1, c.issue["kind"]))
    issues = [
        Issue(id=f"iss_{i + 1}", rank=i + 1, dismissed=False, **c.issue)
        for i, c in enumerate(candidates[:MAX_ISSUES])
    ]

    recommended = min(section_scores, key=lambda s: s.score).section_id if section_scores else None

    return AnalysisResult(
        id=analysis_id or f"an_{session.id}",
        session_id=session.id,
        song_id=song.id,
        key_shift=session.key_shift,
        mode=mode,
        guide_vocal=session.guide_vocal,
        created_at=created_at or datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        total_score=float(round(100.0 * hit_rate)),
        hit_rate=round(hit_rate, 3),
        timing=_timing_label(timing_offset),
        timing_offset=round(timing_offset, 3),
        section_scores=section_scores,
        issues=issues,
        recommended_section_id=recommended,
        user_pitch=song_curve,
        recording_url=session.recording_url,
    )
