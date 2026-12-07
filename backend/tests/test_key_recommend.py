from backend import storage
from backend.coach.key_recommend import recommend
from backend.contracts import SectionOffset, UserProfile


def test_mock_profile_gets_minus_two(song):
    profile = UserProfile.model_validate(storage.read_mock("profile.demo.json"))
    rec = recommend(song, profile.range_low_hz, profile.range_high_hz, [])
    assert rec.recommended_key == -2
    assert "降 2 key" in rec.reason
    assert [o.key_shift for o in rec.options] == song.available_keys


def test_hints_match_mock_file(song):
    profile = UserProfile.model_validate(storage.read_mock("profile.demo.json"))
    rec = recommend(song, profile.range_low_hz, profile.range_high_hz, [])
    mock = storage.read_mock("key-recommendation.demo.json")
    got = rec.model_dump(by_alias=True)["options"]
    assert got == mock["options"]


def test_flat_last_time_mentions_it(song):
    rec = recommend(song, 196.0, 329.63, [SectionOffset(section_id="chorus", mean_cents=-30)])
    assert rec.recommended_key <= -2
    assert "30 音分" in rec.reason


def test_wide_range_keeps_original(song):
    rec = recommend(song, 100.0, 600.0, [])
    assert rec.recommended_key == 0


def test_no_range_yet(song):
    rec = recommend(song, None, None, [])
    assert rec.recommended_key == 0
