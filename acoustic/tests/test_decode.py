import av
import numpy as np
import pytest
from media import CONTAINERS, encode, one_frame, silence, tone

from analyze import SAMPLE_RATE, AudioError, decode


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
