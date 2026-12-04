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


def two_tracks(path):
    """A WebM with a short audio track and a much longer second one."""
    with av.open(str(path), "w", format="webm") as out:
        streams = [out.add_stream("libopus", rate=RATE) for _ in range(2)]
        # Both are set up before the first packet opens them.
        for stream in streams:
            stream.layout = "mono"
        for stream, seconds in zip(streams, (1, 30), strict=True):
            _mux_tone(out, stream, seconds)
    return path


def with_video(path):
    """An MP4 holding a video track besides its audio."""
    with av.open(str(path), "w", format="mp4") as out:
        sound = out.add_stream("aac", rate=RATE)
        sound.layout = "mono"
        picture = out.add_stream("mpeg4", rate=10)
        picture.width = picture.height = 16
        picture.pix_fmt = "yuv420p"
        for index in range(10):
            frame = av.VideoFrame.from_ndarray(
                np.zeros((16, 16, 3), np.uint8), format="rgb24"
            )
            frame.pts = index
            out.mux(picture.encode(frame))
        out.mux(picture.encode(None))
        _mux_tone(out, sound, 1)
    return path


def with_cover_art(path):
    """An MP3 with a picture in its ID3 tag, as music software writes."""
    encode(path, tone(2), "mp3")
    picture = av.CodecContext.create("png", "w")
    picture.width = picture.height = 8
    picture.pix_fmt = "rgb24"
    picture.time_base = Fraction(1, 1)
    frame = av.VideoFrame.from_ndarray(np.zeros((8, 8, 3), np.uint8), format="rgb24")
    png = b"".join(map(bytes, [*picture.encode(frame), *picture.encode(None)]))
    apic = b"\x00image/png\x00\x03\x00" + png
    body = b"APIC" + len(apic).to_bytes(4, "big") + b"\x00\x00" + apic
    size = bytes((len(body) >> shift) & 0x7F for shift in (21, 14, 7, 0))
    audio = path.read_bytes()
    if audio.startswith(b"ID3"):
        skip = 0
        for byte in audio[6:10]:
            skip = skip << 7 | byte
        audio = audio[10 + skip :]
    path.write_bytes(b"ID3\x03\x00\x00" + size + body + audio)
    return path


def as_recorded(path, kind: str):
    """What browsers record: WebM written live, with no length in its header,
    and fragmented MP4."""
    container, codec, options = {
        "chrome": ("webm", "libopus", {"live": "1"}),
        "safari": ("mp4", "aac", {"movflags": "frag_keyframe+empty_moov"}),
        "firefox": ("ogg", "libopus", {}),
    }[kind]
    with av.open(str(path), "w", format=container, options=options) as out:
        stream = out.add_stream(codec, rate=RATE)
        stream.layout = "mono"
        _mux_tone(out, stream, 3)
    return path


def _mux_tone(out, stream, seconds: float):
    samples = tone(seconds)
    size = 960
    resampler = av.AudioResampler(
        format=stream.codec_context.codec.audio_formats[0], layout="mono", rate=RATE
    )
    for start in range(0, len(samples), size):
        frame = av.AudioFrame.from_ndarray(
            samples[start : start + size][np.newaxis, :], format="flt", layout="mono"
        )
        frame.sample_rate = RATE
        frame.pts = start
        frame.time_base = Fraction(1, RATE)
        for converted in resampler.resample(frame):
            out.mux(stream.encode(converted))
    out.mux(stream.encode(None))
