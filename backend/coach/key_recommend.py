"""
Key 推薦（C 負責）。規則與 scripts/gen-mock.mjs 的 buildKeyRecommendation 相同：

- 每個有歌詞的段落取原調最低／最高音（MIDI）。
- 某個 key 下，段落最高音 > 使用者最高音 - 1 半音 → 偏高；最低音 < 使用者最低音 - 1 半音 → 偏低。
- 選 cost 最小的 key：偏高的半音數 × 1.0 + 偏低的半音數 × 0.5（唱不上去比唱不下去難受）。
- 上次最難的段落平均偏低超過 20 音分 → 稍微偏好低一點的 key。
- 同分時選最接近原調的。
"""
from __future__ import annotations

import math
from typing import Optional

from ..contracts import KeyOption, KeyRecommendation, SectionKeyHint, SectionOffset, SongData

NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
HIGH_WEIGHT = 1.0
LOW_WEIGHT = 0.5
FLAT_BIAS = 0.25
FLAT_BIAS_CENTS = -20.0


def hz_to_midi(hz: float) -> float:
    return 69 + 12 * math.log2(hz / 440.0)


def midi_name(m: float) -> str:
    m = int(round(m))
    return f"{NOTE_NAMES[m % 12]}{m // 12 - 1}"


def _section_ranges(song: SongData) -> list[tuple[str, str, float, float]]:
    """[(section_id, label, low_midi, high_midi)]，只含有歌詞的段落，依段落順序。"""
    out = []
    for s in song.sections:
        ms = [round(hz_to_midi(w.target_hz), 2) for l in song.lines if l.section_id == s.id for w in l.words if w.target_hz]
        if ms:
            out.append((s.id, s.label, min(ms), max(ms)))
    return out


def _hints(ranges, k: int, user_low: float, user_high: float) -> list[SectionKeyHint]:
    hints = []
    for sid, _label, lo, hi in ranges:
        lo, hi = lo + k, hi + k
        if hi > user_high - 1:
            hints.append(SectionKeyHint(section_id=sid, tendency="high", detail=f"最高音 {midi_name(hi)} 接近或超過你的最高音，容易唱不上去"))
        elif lo < user_low - 1:
            hints.append(SectionKeyHint(section_id=sid, tendency="low", detail=f"最低音 {midi_name(lo)} 低於你的最低音，聲音可能會虛"))
        else:
            hints.append(SectionKeyHint(section_id=sid, tendency="ok", detail=f"落在 {midi_name(lo)}–{midi_name(hi)}，在你的音域內"))
    return hints


def _summary(hints: list[SectionKeyHint]) -> str:
    highs = sum(h.tendency == "high" for h in hints)
    lows = sum(h.tendency == "low" for h in hints)
    if not highs and not lows:
        return "每一段都在你的音域內。"
    parts = []
    if highs:
        parts.append(f"{highs} 段可能偏高")
    if lows:
        parts.append(f"{lows} 段可能偏低")
    return "、".join(parts) + "。"


def _cost(ranges, k: int, user_low: float, user_high: float) -> float:
    cost = 0.0
    for _sid, _label, lo, hi in ranges:
        cost += max(0.0, hi + k - (user_high - 1)) * HIGH_WEIGHT
        cost += max(0.0, (user_low - 1) - (lo + k)) * LOW_WEIGHT
    return cost


def recommend(
    song: SongData,
    range_low_hz: Optional[float],
    range_high_hz: Optional[float],
    previous_section_offsets: Optional[list[SectionOffset]] = None,
) -> KeyRecommendation:
    ranges = _section_ranges(song)
    keys = sorted(song.available_keys) or [0]

    if range_low_hz is None or range_high_hz is None or not ranges:
        options = [KeyOption(key_shift=k, summary="還沒做音域測試，無法判斷。", section_hints=[]) for k in keys]
        return KeyRecommendation(
            song_id=song.id,
            recommended_key=0 if 0 in keys else keys[len(keys) // 2],
            reason="還沒做音域測試，先用原調；做完音域測試後會給你更準的建議。",
            options=options,
        )

    # 使用者音域不取整（與 scripts/gen-mock.mjs 一致），歌曲音高取到小數 2 位
    user_low, user_high = hz_to_midi(range_low_hz), hz_to_midi(range_high_hz)
    hardest = max(ranges, key=lambda r: r[3])
    offsets = {o.section_id: o.mean_cents for o in previous_section_offsets or []}
    flat_last_time = offsets.get(hardest[0], 0.0) < FLAT_BIAS_CENTS

    def total_cost(k: int) -> float:
        c = _cost(ranges, k, user_low, user_high)
        if flat_last_time:
            c += FLAT_BIAS * k
        return c

    best = min(keys, key=lambda k: (round(total_cost(k), 6), abs(k), k))
    options = []
    for k in keys:
        hints = _hints(ranges, k, user_low, user_high)
        options.append(KeyOption(key_shift=k, summary=_summary(hints), section_hints=hints))

    return KeyRecommendation(
        song_id=song.id,
        recommended_key=best,
        reason=_reason(ranges, hardest, best, user_low, user_high, offsets.get(hardest[0]) if flat_last_time else None),
        options=options,
    )


def _reason(ranges, hardest, k: int, user_low: float, user_high: float, flat_cents: Optional[float]) -> str:
    _sid, label, lo, hi = hardest
    last = f"，上次在這段平均偏低 {abs(round(flat_cents))} 音分" if flat_cents is not None else ""
    if k == 0:
        return f"原調每一段大致都在你的音域內（你的音域 {midi_name(user_low)}–{midi_name(user_high)}），直接用原調唱就好{last}。"
    if k < 0:
        return (
            f"原調{label}落在 {midi_name(lo)}–{midi_name(hi)}，貼近你的最高音 {midi_name(user_high)}{last}。"
            f"降 {-k} key 後落在 {midi_name(lo + k)}–{midi_name(hi + k)}，比較不容易唱不上去。"
        )
    lowest = min(ranges, key=lambda r: r[2])
    return (
        f"原調{lowest[1]}最低到 {midi_name(lowest[2])}，低於你的最低音 {midi_name(user_low)}。"
        f"升 {k} key 後落在 {midi_name(lowest[2] + k)}–{midi_name(lowest[3] + k)}，聲音比較不會虛。"
    )
