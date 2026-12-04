import av
import numpy as np
import pytest
from media import (
    CONTAINERS,
    as_recorded,
    encode,
    one_frame,
    silence,
    tone,
    two_tracks,
    with_cover_art,
    with_video,
)

from analyze import SAMPLE_RATE, AudioError, decode, measure, read


@pytest.mark.parametrize("kind", CONTAINERS)
def test_decodes_each_container_to_mono_16k(tmp_path, kind):
    path = encode(tmp_path / f"a.{CONTAINERS[kind][0]}", tone(3), kind)

    samples = decode(path)

    assert samples.ndim == 1
    assert len(samples) / SAMPLE_RATE == pytest.approx(3, abs=0.15)
    # AAC overshoots at the onset, so compare the level away from the edges.
    middle = samples[SAMPLE_RATE : 2 * SAMPLE_RATE]
    assert np.sqrt(np.mean(middle**2)) == pytest.approx(0.354, abs=0.03)


@pytest.mark.parametrize("content", [b"", b"not audio at all" * 100])
def test_refuses_what_is_not_audio(tmp_path, content):
    path = tmp_path / "a.webm"
    path.write_bytes(content)

    with pytest.raises(AudioError) as error:
        decode(path)

    assert error.value.code == "undecodable"


def test_refuses_audio_with_no_samples(tmp_path):
    path = encode(tmp_path / "a.wav", silence(0))

    with pytest.raises(AudioError) as error:
        decode(path)

    assert error.value.code == "undecodable"


def test_a_playlist_cannot_pull_in_other_files(tmp_path):
    encode(tmp_path / "private.wav", tone(1))
    playlist = tmp_path / "take"
    playlist.write_text("ffconcat version 1.0\nfile private.wav\n")

    with pytest.raises(AudioError) as error:
        decode(playlist)

    assert error.value.code == "undecodable"


def test_allows_up_to_five_seconds_over_twenty_minutes(tmp_path):
    path = encode(tmp_path / "a.wav", silence(1204.9, rate=8000), rate=8000)

    assert len(decode(path)) / SAMPLE_RATE == pytest.approx(1204.9, abs=0.1)


def test_refuses_audio_over_the_limit(tmp_path):
    path = encode(tmp_path / "a.wav", silence(1206, rate=8000), rate=8000)

    with pytest.raises(AudioError) as error:
        decode(path)

    assert error.value.code == "too-long"


def test_a_gap_in_timestamps_counts_towards_the_limit(tmp_path):
    path = encode(tmp_path / "a.webm", tone(2), "webm/opus", gap_after=3600)

    with pytest.raises(AudioError) as error:
        decode(path)

    assert error.value.code == "too-long"


def test_a_damaged_stretch_does_not_lose_the_take(tmp_path):
    path = encode(tmp_path / "a.mp3", tone(5), "mp3")
    data = bytearray(path.read_bytes())
    middle = len(data) // 2
    data[middle : middle + 600] = b"\xff" * 600
    path.write_bytes(bytes(data))

    assert len(decode(path)) / SAMPLE_RATE == pytest.approx(5, abs=0.5)


@pytest.fixture
def resampled(monkeypatch):
    """The lengths of the frames that reach the resampler."""
    seen = []
    real = av.AudioResampler

    class Spy:
        def __init__(self, **options):
            self.real = real(**options)

        def resample(self, frame):
            seen.append(frame and frame.samples)
            return self.real.resample(frame)

    monkeypatch.setattr(av, "AudioResampler", Spy)
    return seen


def test_refuses_a_sample_rate_that_would_swell_when_resampled(tmp_path, request):
    path = one_frame(tmp_path / "a.mkv", 1_000_000, 100)
    resampled = request.getfixturevalue("resampled")

    with pytest.raises(AudioError) as error:
        decode(path)

    assert error.value.code == "undecodable"
    assert resampled == []


def test_refuses_an_overlong_frame_before_resampling_it(tmp_path, monkeypatch, request):
    path = one_frame(tmp_path / "a.mkv", 1_000_000, 8000)  # 125 s
    resampled = request.getfixturevalue("resampled")
    monkeypatch.setattr("analyze.MAX_SECONDS", 100)

    with pytest.raises(AudioError) as error:
        decode(path)

    assert error.value.code == "too-long"
    assert resampled == []


@pytest.mark.parametrize("make", [two_tracks, with_video])
def test_refuses_anything_but_one_audio_stream(tmp_path, make):
    path = make(tmp_path / "take")

    with pytest.raises(AudioError) as error:
        decode(path)

    assert error.value.code == "undecodable"


def test_cover_art_is_not_a_video_stream(tmp_path):
    path = with_cover_art(tmp_path / "a.mp3")
    with av.open(str(path)) as file:
        assert file.streams.video  # or the test shows nothing

    assert len(decode(path)) / SAMPLE_RATE == pytest.approx(2, abs=0.15)


@pytest.mark.parametrize("kind", CONTAINERS)
def test_the_length_of_ordinary_audio_is_what_it_holds(tmp_path, kind):
    path = encode(tmp_path / f"a.{CONTAINERS[kind][0]}", tone(3), kind)

    assert measure(*read(path))["durationMs"] == pytest.approx(3000, abs=150)


@pytest.mark.parametrize("kind", ["chrome", "safari", "firefox"])
def test_reads_what_browsers_record(tmp_path, kind):
    path = as_recorded(tmp_path / "take", kind)

    assert measure(*read(path))["durationMs"] == pytest.approx(3000, abs=150)


def test_missing_stretches_of_timestamps_count_towards_the_length(tmp_path):
    path = encode(tmp_path / "a.webm", tone(5), "webm/opus", gap_after=1000)

    samples, extent = read(path)
    result = measure(samples, extent)

    assert len(samples) / SAMPLE_RATE == pytest.approx(5, abs=0.15)
    assert result["durationMs"] == pytest.approx(1_005_000, abs=200)
    # Windows describe the sound there is, so none lies past it.
    assert result["pitch"]["windows"][-1]["endMs"] <= 5200
