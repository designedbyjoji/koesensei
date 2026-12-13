import numpy as np
import pytest

from backend.coach.pitch import yin
from backend.coach.scoring import (
    _Track,
    _line_onsets,
    analyze,
    fold_cents,
)
from backend.contracts import PitchCurve
from backend.tests.conftest import synth_singing

SR = 16000


@pytest.fixture(scope="module")
def clean_curve():
    from backend import storage
    from backend.contracts import SingingSession, SongData

    song = SongData.model_validate(storage.read_mock("song.demo.json"))
    sess = SingingSession.model_validate(storage.read_mock("session.demo.json"))
    return yin(synth_singing(song, sess.key_shift, sess.latency_offset, SR), SR)


def test_fold_cents():
    assert np.allclose(fold_cents(np.array([0, 1200, -1200, 1190, -30])), [0, 0, 0, -10, -30])


def test_clean_singing_scores_high(song, session, clean_curve):
    result = analyze(song, session, clean_curve)
    assert result.total_score >= 90, result.section_scores
    assert result.timing == "onTime"
    assert all(s.state == "pass" for s in result.section_scores)
    assert not [i for i in result.issues if i.kind in ("flat", "sharp")]
    # 使用者曲線已換到歌曲時間軸
    assert result.user_pitch.start_time == pytest.approx(-session.latency_offset)



def test_small_pitch_deviation_is_not_reported_as_issue(song, session):
    ref = song.reference_pitch
    hop = ref.hop_seconds
    sample_count = int(np.ceil((song.duration + session.latency_offset) / hop))
    detune_ratio = 2 ** (30.0 / 1200.0)
    hz = []

    for i in range(sample_count):
        song_time = i * hop - session.latency_offset
        frame = int(round((song_time - ref.start_time) / hop))

        if 0 <= frame < len(ref.hz) and ref.hz[frame] is not None:
            target = ref.hz[frame] * 2 ** (session.key_shift / 12)
            hz.append(target * detune_ratio)
        else:
            hz.append(None)

    curve = PitchCurve(
        hop_seconds=hop,
        start_time=0.0,
        hz=hz,
    )
    result = analyze(song, session, curve)

    assert result.total_score >= 90
    assert not [
        issue for issue in result.issues
        if issue.kind in ("flat", "sharp")
    ]



def test_detuned_word_is_top_issue(song, session):
    word = song.lines[4].words[2]
    assert word.text == "聽"
    detune = lambda t: -60.0 if word.start <= t < word.end else 0.0
    curve = yin(synth_singing(song, session.key_shift, session.latency_offset, SR, detune), SR)
    result = analyze(song, session, curve)
    top = result.issues[0]
    assert (top.kind, top.line_index, top.word_index) == ("flat", 4, 2)
    assert top.cents_offset == pytest.approx(-60, abs=10)
    assert "聽" in top.title and "偏低" in top.title


def test_octave_lower_is_not_wrong(song, session):
    curve = yin(synth_singing(song, session.key_shift - 12, session.latency_offset, SR), SR)
    result = analyze(song, session, curve)
    assert result.total_score >= 85


def test_deterministic(song, session, clean_curve):
    a = analyze(song, session, clean_curve, created_at="x")
    b = analyze(song, session, clean_curve, created_at="x")
    assert a.model_dump() == b.model_dump()


def test_casual_is_more_lenient(song, session):
    detune = lambda t: -70.0 if 20 <= t < 30 else 0.0
    curve = yin(synth_singing(song, session.key_shift, session.latency_offset, SR, detune), SR)
    training = analyze(song, session, curve)
    casual = analyze(song, session.model_copy(update={"mode": "casual"}), curve)
    chorus = lambda r: next(s for s in r.section_scores if s.section_id == "chorus")
    assert chorus(training).state == "fail"
    assert chorus(casual).score > chorus(training).score
    assert training.recommended_section_id == "chorus"


def test_early_end_excludes_unreached_lines(song, session, clean_curve):
    # 只保留錄音到第一句結束後；後續句子不應被當成未命中而扣分。
    first_line = next(
        line for line in song.lines
        if line.start >= session.range.start - 1e-6
        and line.end <= session.range.end + 1e-6
    )
    cutoff = first_line.end + 0.05
    rec_cutoff = session.latency_offset + (
        cutoff - session.range.start
    ) / session.playback_rate
    sample_count = max(
        1,
        int(np.floor((rec_cutoff - clean_curve.start_time) / clean_curve.hop_seconds)) + 1,
    )
    shortened_curve = clean_curve.model_copy(
        update={"hz": clean_curve.hz[:sample_count]}
    )

    result = analyze(song, session, shortened_curve, created_at="early-end")

    expected_sections = {
        line.section_id for line in song.lines
        if line.start >= session.range.start - 1e-6
        and line.end <= min(session.range.end, cutoff) + 1e-6
    }
    assert expected_sections
    assert {score.section_id for score in result.section_scores} == expected_sections
    assert result.total_score >= 90


def test_line_onsets_tolerates_brief_pitch_dropout(song, session):
    line = next(
        line for line in song.lines
        if line.start >= session.range.start - 1e-6
        and line.end <= session.range.end + 1e-6
    )

    times = line.start + np.array([
        -0.04, -0.02, 0.00, 0.02, 0.04, 0.06, 0.08, 0.10
    ])
    hz = np.array([
        np.nan, np.nan, 220.0, 220.0,
        np.nan, 220.0, 220.0, 220.0
    ])

    user = _Track(times=times, hz=hz)
    result = _line_onsets(song, session, user, {line.index})

    assert line.index in result
    assert result[line.index] == pytest.approx(0.0)


def test_line_onsets_rejects_single_pitch_sample(song, session):
    line = next(
        line for line in song.lines
        if line.start >= session.range.start - 1e-6
        and line.end <= session.range.end + 1e-6
    )

    times = line.start + np.array([
        -0.04, -0.02, 0.00, 0.02, 0.04, 0.06
    ])
    hz = np.array([
        np.nan, np.nan, 220.0, np.nan, np.nan, np.nan
    ])

    user = _Track(times=times, hz=hz)
    result = _line_onsets(song, session, user, {line.index})

    assert line.index not in result

def test_entire_song_sharp(song, session):
    detune = lambda t: 100.0

    curve = yin(
        synth_singing(
            song,
            session.key_shift,
            session.latency_offset,
            SR,
            detune,
        ),
        SR,
    )

    result = analyze(song, session, curve)

    assert any(issue.kind == "sharp" for issue in result.issues)

def test_entire_song_flat(song, session):
    detune = lambda t: -100.0

    curve = yin(
        synth_singing(
            song,
            session.key_shift,
            session.latency_offset,
            SR,
            detune,
        ),
        SR,
    )

    result = analyze(song, session, curve)

    assert any(issue.kind == "flat" for issue in result.issues)

def test_local_pitch_deviation_is_reported(song, session):
    def detune(t):
        return 100.0 if 10.0 <= t <= 15.0 else 0.0

    curve = yin(
        synth_singing(
            song,
            session.key_shift,
            session.latency_offset,
            SR,
            detune,
        ),
        SR,
    )

    result = analyze(song, session, curve)

    assert any(issue.kind == "sharp" for issue in result.issues)

def test_gradual_pitch_drift_is_reported(song, session):
    def detune(t):
        if 10.0 <= t <= 15.0:
            return -(t - 10.0) * 20.0
        return 0.0

    curve = yin(
        synth_singing(
            song,
            session.key_shift,
            session.latency_offset,
            SR,
            detune,
        ),
        SR,
    )

    result = analyze(song, session, curve)

    assert any(issue.kind == "flat" for issue in result.issues)

def test_missing_singing_is_detected(song, session):
    def detune(t):
        return 0.0

    audio = synth_singing(
        song,
        session.key_shift,
        session.latency_offset,
        SR,
        detune,
    )

    # 將 10–15 秒區間的音訊靜音
    start = int(10.0 * SR)
    end = int(15.0 * SR)
    audio[start:end] = 0.0

    curve = yin(audio, SR)
    result = analyze(song, session, curve)

    assert result.total_score < 100

def test_moderate_local_pitch_deviation_is_reported(song, session):
    def detune(t):
        return 60.0 if 10.0 <= t <= 15.0 else 0.0

    curve = yin(
        synth_singing(
            song,
            session.key_shift,
            session.latency_offset,
            SR,
            detune,
        ),
        SR,
    )

    result = analyze(song, session, curve)

    assert any(issue.kind == "sharp" for issue in result.issues)

def test_small_local_pitch_deviation_is_not_reported(song, session):
    def detune(t):
        return 30.0 if 10.0 <= t <= 15.0 else 0.0

    curve = yin(
        synth_singing(
            song,
            session.key_shift,
            session.latency_offset,
            SR,
            detune,
        ),
        SR,
    )

    result = analyze(song, session, curve)

    assert not any(
        issue.kind in ("sharp", "flat")
        for issue in result.issues
    )
