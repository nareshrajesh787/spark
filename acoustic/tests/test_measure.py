import json

import numpy as np
import pytest
from media import CONTAINERS, encode, silence, tone

from analyze import SAMPLE_RATE, decode, measure


def t(seconds, hz=220.0, amplitude=0.5):
    return tone(seconds, hz, amplitude, SAMPLE_RATE)


def s(seconds):
    return silence(seconds, SAMPLE_RATE)


@pytest.mark.parametrize("kind", CONTAINERS)
def test_a_tone_in_each_container(tmp_path, kind):
    path = encode(tmp_path / f"a.{CONTAINERS[kind][0]}", tone(3), kind)

    result = measure(decode(path))

    assert result["durationMs"] == pytest.approx(3000, abs=150)
    assert result["pitch"]["medianHz"] == pytest.approx(220, abs=3)
    assert result["pitch"]["rangeSemitones"] < 1
    assert result["loudness"]["meanDb"] == pytest.approx(-9, abs=1.5)


@pytest.mark.parametrize("kind", CONTAINERS)
def test_silence_in_each_container(tmp_path, kind):
    path = encode(tmp_path / f"a.{CONTAINERS[kind][0]}", silence(3), kind)

    result = measure(decode(path))

    assert result["pitch"]["medianHz"] == 0
    assert result["pitch"]["rangeSemitones"] == 0
    assert [w["medianHz"] for w in result["pitch"]["windows"]] == [None]
    assert result["loudness"]["meanDb"] <= -60
    assert result["loudness"]["rangeDb"] == 0
    assert result["loudness"]["trailingOff"] == []
    json.dumps(result, allow_nan=False)


@pytest.mark.parametrize("samples", [1, 100, 700, 1500])
def test_a_scrap_of_audio_is_measured_without_failing(samples):
    result = measure(t(1)[:samples])

    assert result["pitch"]["medianHz"] >= 0
    json.dumps(result, allow_nan=False)


def test_windows_cover_the_take_in_fifteen_second_steps():
    result = measure(np.concatenate([t(15, 200), s(15), t(5, 300, 0.05)]))

    pitch = result["pitch"]["windows"]
    loudness = result["loudness"]["windows"]
    spans = [(0, 15000), (15000, 30000), (30000, 35000)]
    assert [(w["startMs"], w["endMs"]) for w in pitch] == spans
    assert [(w["startMs"], w["endMs"]) for w in loudness] == spans
    assert pitch[0]["medianHz"] == pytest.approx(200, abs=3)
    assert pitch[1]["medianHz"] is None
    assert pitch[2]["medianHz"] == pytest.approx(300, abs=4)
    assert loudness[0]["db"] == pytest.approx(-9, abs=0.5)
    assert loudness[1]["db"] <= -60
    assert loudness[2]["db"] == pytest.approx(-29, abs=0.5)


def test_pitch_range_in_semitones():
    result = measure(np.concatenate([t(3, 150), t(3, 300)]))

    assert result["pitch"]["rangeSemitones"] == pytest.approx(12, abs=0.5)


@pytest.mark.parametrize("hz", [70, 450])
def test_pitch_is_found_across_the_speaking_range(hz):
    assert measure(t(2, hz))["pitch"]["medianHz"] == pytest.approx(hz, rel=0.03)


def test_loudness_ignores_silence_and_reports_variation():
    result = measure(np.concatenate([t(3), s(5), t(3, amplitude=0.1)]))

    # Speech only: the mean power of the two tones, 14 dB apart.
    assert result["loudness"]["meanDb"] == pytest.approx(-11.8, abs=0.5)
    assert result["loudness"]["rangeDb"] == pytest.approx(14, abs=1)


def test_marks_a_phrase_that_trails_off():
    quiet_end = np.concatenate([t(2), t(0.6, amplitude=0.1)])

    result = measure(np.concatenate([t(2), s(1), quiet_end, s(1)]))

    [span] = result["loudness"]["trailingOff"]
    assert span["startMs"] == pytest.approx(5000, abs=40)
    assert span["endMs"] == pytest.approx(5600, abs=40)


def test_a_small_drop_is_not_trailing_off():
    # 0.5 -> 0.3 is about 4.4 dB.
    result = measure(np.concatenate([t(2), t(0.6, amplitude=0.3), s(1)]))

    assert result["loudness"]["trailingOff"] == []


def test_a_short_burst_is_not_judged_for_trailing_off():
    result = measure(np.concatenate([t(0.3), t(0.6, amplitude=0.1), s(1)]))

    assert result["loudness"]["trailingOff"] == []


def test_a_brief_gap_does_not_split_a_phrase():
    phrase = np.concatenate([t(1), s(0.15), t(1), t(0.6, amplitude=0.1)])

    assert len(measure(phrase)["loudness"]["trailingOff"]) == 1
