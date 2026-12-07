"""
跨模組資料結構的 Python 版本 — keep in sync with contracts/*.ts（修改前需全組同意）。

Python 屬性用 snake_case，JSON 一律 camelCase（alias）。FastAPI 的 response_model
預設用 alias 輸出；自己序列化時記得 model_dump(by_alias=True)。
"""
from __future__ import annotations

from typing import Literal, Optional, Union

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel


class Model(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


# ---------------------------------------------------------------- common.ts
Seconds = float
Hz = float
Cents = float
Semitones = int
ISODateString = str
ScoringMode = Literal["casual", "training"]


class TimeRange(Model):
    start: Seconds
    end: Seconds


class PitchCurve(Model):
    """第 i 個 frame 的時間 = start_time + i * hop_seconds；沒有有效音高為 None。"""

    hop_seconds: Seconds
    start_time: Seconds
    hz: list[Optional[Hz]]


# ---------------------------------------------------------------- song.ts (A)
SectionKind = Literal["intro", "verse", "prechorus", "chorus", "bridge", "outro", "other"]


class Section(Model):
    id: str
    label: str
    kind: SectionKind
    start: Seconds
    end: Seconds


class LyricWord(Model):
    text: str
    start: Seconds
    end: Seconds
    target_hz: Optional[Hz]


class LyricLine(Model):
    index: int
    section_id: str
    start: Seconds
    end: Seconds
    words: list[LyricWord]


class KeyedStems(Model):
    key_shift: Semitones
    instrumental: str
    vocals: str


class VocalRange(Model):
    low_hz: Hz
    high_hz: Hz


class SongData(Model):
    id: str
    title: str
    artist: Optional[str]
    duration: Seconds
    created_at: ISODateString
    available_keys: list[Semitones]
    stems: list[KeyedStems]
    reference_pitch: PitchCurve
    lines: list[LyricLine]
    sections: list[Section]
    vocal_range: VocalRange


JobState = Literal["queued", "processing", "done", "failed", "cancelled"]
JobStepName = Literal["separate", "pitch", "align", "segment"]
JobStepState = Literal["pending", "running", "done", "failed"]


class JobStep(Model):
    name: JobStepName
    state: JobStepState
    progress: float


class SongJob(Model):
    song_id: str
    state: JobState
    steps: list[JobStep]
    error: Optional[str]
    updated_at: ISODateString


class SongSummary(Model):
    id: str
    title: str
    artist: Optional[str]
    duration: Optional[Seconds]
    job_state: JobState
    created_at: ISODateString


# ---------------------------------------------------------------- session.ts (B)
class SingingRange(Model):
    start: Seconds
    end: Seconds
    section_id: Optional[str]


class SingingSession(Model):
    """recTime → songTime = range.start + (recTime - latency_offset) * playback_rate"""

    id: str
    song_id: str
    key_shift: Semitones
    mode: ScoringMode
    range: SingingRange
    playback_rate: float
    guide_vocal: bool
    recording_url: Optional[str]
    latency_offset: Seconds
    started_at: ISODateString


# ---------------------------------------------------------------- analysis.ts (C)
PassState = Literal["pass", "close", "fail"]
Timing = Literal["early", "onTime", "late"]
Confidence = Literal["high", "medium", "low"]
IssueKind = Literal["flat", "sharp", "unstable", "early", "late"]


class SectionScore(Model):
    section_id: str
    score: float
    state: PassState


class Issue(Model):
    id: str
    rank: int
    kind: IssueKind
    section_id: str
    line_index: int
    word_index: Optional[int]
    title: str
    detail: str
    cents_offset: Optional[Cents]
    confidence: Confidence
    compare_range: TimeRange
    dismissed: bool


class AnalysisResult(Model):
    id: str
    session_id: str
    song_id: str
    key_shift: Semitones
    mode: ScoringMode
    guide_vocal: bool
    created_at: ISODateString
    total_score: float
    hit_rate: float
    timing: Timing
    timing_offset: Seconds
    section_scores: list[SectionScore]
    issues: list[Issue]
    recommended_section_id: Optional[str]
    user_pitch: PitchCurve
    recording_url: Optional[str]


class Note(Model):
    id: str
    song_id: str
    section_id: str
    line_index: int
    word_index: Optional[int]
    text: str
    source: Literal["ai", "user"]
    enabled: bool
    created_at: ISODateString


class SectionKeyHint(Model):
    section_id: str
    tendency: Literal["high", "low", "ok"]
    detail: str


class KeyOption(Model):
    key_shift: Semitones
    summary: str
    section_hints: list[SectionKeyHint]


class KeyRecommendation(Model):
    song_id: str
    recommended_key: Semitones
    reason: str
    options: list[KeyOption]


class ChatMessage(Model):
    role: Literal["user", "assistant"]
    content: str


class ChatRequest(Model):
    analysis: AnalysisResult
    messages: list[ChatMessage]


class DrillAction(Model):
    type: Literal["drill"] = "drill"
    section_id: str


class ChatReply(Model):
    reply: str
    action: Optional[DrillAction]


# ---------------------------------------------------------------- profile.ts (D)
class UserSettings(Model):
    default_mode: ScoringMode
    mic_device_id: Optional[str]
    latency_offset: Seconds
    headphones: Optional[bool]
    keep_recordings: bool


class UserProfile(Model):
    onboarded: bool
    range_low_hz: Optional[Hz]
    range_high_hz: Optional[Hz]
    goal: Optional[str]
    settings: UserSettings


class PracticeAttempt(Model):
    at: ISODateString
    score: float
    key_shift: Semitones
    playback_rate: float
    passed: bool


class SectionPractice(Model):
    section_id: str
    attempts: list[PracticeAttempt]
    streak: int
    best_streak: int


class KeyLadder(Model):
    steps: list[Semitones]
    passed: list[Semitones]
    current: Semitones


class ScoreHistoryEntry(Model):
    analysis_id: str
    at: ISODateString
    total_score: float
    key_shift: Semitones
    guide_vocal: bool


class KeyAdoption(Model):
    at: ISODateString
    recommended_key: Semitones
    chosen_key: Semitones


class PracticeRecord(Model):
    song_id: str
    sections: list[SectionPractice]
    key_ladder: Optional[KeyLadder]
    history: list[ScoreHistoryEntry]
    key_adoptions: list[KeyAdoption]


# ---------------------------------------------------------------- api.ts
class ProfileRange(Model):
    range_low_hz: Optional[Hz]
    range_high_hz: Optional[Hz]


class SectionOffset(Model):
    section_id: str
    mean_cents: Cents


class KeyRecommendationRequest(Model):
    song_id: str
    profile: ProfileRange
    previous_section_offsets: list[SectionOffset] = Field(default_factory=list)


class IssueDismissedFeedback(Model):
    type: Literal["issueDismissed"]
    analysis_id: str
    issue_id: str


class KeyAdoptionFeedback(Model):
    type: Literal["keyAdoption"]
    song_id: str
    recommended_key: int
    chosen_key: int


CoachFeedback = Union[IssueDismissedFeedback, KeyAdoptionFeedback]
