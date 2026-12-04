"""Generated audio for tests: tones and silence, encoded with PyAV."""

from fractions import Fraction

import av
import numpy as np

RATE = 48_000

# name -> (extension, ffmpeg container, codec)
CONTAINERS = {
    "webm/opus": ("webm", "webm", "libopus"),
    "mp4/aac": ("mp4", "mp4", "aac"),
    "mp3": ("mp3", "mp3", "libmp3lame"),
    "wav": ("wav", "wav", "pcm_s16le"),
    "ogg": ("ogg", "ogg", "libopus"),
    "aac": ("aac", "adts", "aac"),
}


def tone(seconds: float, hz: float = 220.0, amplitude: float = 0.5, rate: int = RATE):
    t = np.arange(round(seconds * rate)) / rate
    return (amplitude * np.sin(2 * np.pi * hz * t)).astype(np.float32)


def silence(seconds: float, rate: int = RATE):
    return np.zeros(round(seconds * rate), dtype=np.float32)


def one_frame(path, count: int, rate: int):
    """A matroska file holding all of `count` silent samples in a single frame."""
    with av.open(str(path), "w", format="matroska") as out:
        stream = out.add_stream("pcm_s16le", rate=rate)
        stream.layout = "mono"
        frame = av.AudioFrame.from_ndarray(
            np.zeros((1, count), np.int16), format="s16", layout="mono"
        )
        frame.sample_rate = rate
        frame.pts = 0
        frame.time_base = Fraction(1, rate)
        out.mux(stream.encode(frame))
        out.mux(stream.encode(None))
    return path


def encode(path, samples, kind: str = "wav", rate: int = RATE, gap_after: int = 0):
    """Writes mono `samples` to `path`. `gap_after` seconds of missing
    timestamps are inserted halfway through."""
    _, container, codec = CONTAINERS[kind]
    pcm = (np.clip(samples, -1, 1) * 32767).astype(np.int16)
    with av.open(str(path), "w", format=container) as out:
        stream = out.add_stream(codec, rate=rate)
        stream.layout = "mono"
        resampler = av.AudioResampler(
            format=stream.codec_context.codec.audio_formats[0], layout="mono", rate=rate
        )
        chunk = rate // 50
        for start in range(0, len(pcm), chunk):
            frame = av.AudioFrame.from_ndarray(
                pcm[start : start + chunk][np.newaxis, :], format="s16", layout="mono"
            )
            frame.sample_rate = rate
            jump = gap_after * rate if start >= len(pcm) // 2 else 0
            frame.pts = start + jump
            frame.time_base = Fraction(1, rate)
            for converted in resampler.resample(frame):
                out.mux(stream.encode(converted))
        out.mux(stream.encode(None))
    return path
