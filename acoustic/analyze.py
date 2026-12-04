"""Decodes a take and measures its pitch and loudness."""

from collections.abc import Iterator

import av
import numpy as np
import parselmouth

SAMPLE_RATE = 16_000
# The longest take is 20 minutes; recorders overshoot a little.
MAX_SECONDS = 20 * 60 + 5
# Speech is never recorded below this, and a lower rate would multiply the
# memory a frame takes once resampled.
MIN_SAMPLE_RATE = 8_000

# The containers a take may arrive in. Anything else FFmpeg knows, playlists
# that pull in other files or addresses among them, is refused.
_OPEN_OPTIONS = {
    "format_whitelist": "matroska,webm,mov,mp4,m4a,mp3,wav,ogg,aac",
    "protocol_whitelist": "file",
}

PITCH_FLOOR_HZ = 60
PITCH_CEILING_HZ = 500
PITCH_STEP_SECONDS = 0.01
# Less voiced sound than this in a window is too little to give it a pitch.
MIN_WINDOW_VOICED_MS = 200
WINDOW_MS = 15_000

FRAME_MS = 20
SILENCE_DB = -100.0
# A frame is speech if it is within this much of the take's loud frames...
SPEECH_BELOW_PEAK_DB = 25
# ...and not quieter than this.
SPEECH_FLOOR_DB = -60
# A quieter stretch longer than this ends a phrase.
PHRASE_GAP_MS = 300
TAIL_MS = 600
# Shorter phrases are mostly tail, so there is nothing to compare it with.
MIN_PHRASE_MS = 2 * TAIL_MS
TRAILING_OFF_DB = 6


class AudioError(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def decode(path) -> np.ndarray:
    """The first audio stream as mono 16 kHz samples."""
    chunks: list[np.ndarray] = []
    try:
        with av.open(str(path), options=_OPEN_OPTIONS) as file:
            if not file.streams.audio:
                raise AudioError("undecodable")
            chunks.extend(_resampled(file))
    except (av.FFmpegError, ValueError) as error:
        raise AudioError("undecodable") from error
    if not sum(map(len, chunks)):
        raise AudioError("undecodable")
    return np.concatenate(chunks)


def _resampled(file) -> Iterator[np.ndarray]:
    resampler = av.AudioResampler(format="flt", layout="mono", rate=SAMPLE_RATE)
    first = None
    seconds = 0.0
    for packet in file.demux(file.streams.audio[0]):
        try:
            frames = packet.decode()
        except av.InvalidDataError:
            continue  # a damaged packet costs a moment, not the take
        for frame in frames:
            # Both limits apply before resampling, which allocates for the result.
            if frame.sample_rate < MIN_SAMPLE_RATE:
                raise AudioError("undecodable")
            seconds += frame.samples / frame.sample_rate
            if seconds > MAX_SECONDS:
                raise AudioError("too-long")
            if frame.time is not None:
                # Gaps in the timestamps are time too, though they hold no samples.
                first = frame.time if first is None else first
                if frame.time - first > MAX_SECONDS:
                    raise AudioError("too-long")
                frame.pts = None
            for out in resampler.resample(frame):
                yield out.to_ndarray()[0]
    if first is not None:
        for out in resampler.resample(None):
            yield out.to_ndarray()[0]


def measure(samples: np.ndarray) -> dict:
    """`Acoustics`, as `web/src/analysis/types.ts` declares it. Levels are in
    dB relative to full scale."""
    duration_ms = round(len(samples) * 1000 / SAMPLE_RATE)
    windows = [
        (start, min(start + WINDOW_MS, duration_ms))
        for start in range(0, duration_ms, WINDOW_MS)
    ]
    return {
        "durationMs": duration_ms,
        "pitch": _pitch(samples, windows),
        "loudness": _loudness(samples, windows, duration_ms),
    }


def _pitch(samples: np.ndarray, windows: list[tuple[int, int]]) -> dict:
    times_ms, hz = np.empty(0), np.empty(0)
    # Praat needs three periods of the lowest pitch.
    if len(samples) > 3 * SAMPLE_RATE / PITCH_FLOOR_HZ:
        pitch = parselmouth.Sound(
            samples.astype(np.float64), sampling_frequency=SAMPLE_RATE
        ).to_pitch(
            time_step=PITCH_STEP_SECONDS,
            pitch_floor=PITCH_FLOOR_HZ,
            pitch_ceiling=PITCH_CEILING_HZ,
        )
        frequency = pitch.selected_array["frequency"]
        voiced = frequency > 0
        times_ms, hz = pitch.xs()[voiced] * 1000, frequency[voiced]

    def median(values: np.ndarray) -> float:
        return round(float(np.median(values)), 1)

    def window_median(start: int, end: int) -> float | None:
        inside = hz[(times_ms >= start) & (times_ms < end)]
        enough = len(inside) * PITCH_STEP_SECONDS * 1000 >= MIN_WINDOW_VOICED_MS
        return median(inside) if enough else None

    semitones = 0.0
    if len(hz):
        low, high = np.percentile(hz, [5, 95])
        semitones = round(float(12 * np.log2(high / low)), 1)
    return {
        "medianHz": median(hz) if len(hz) else 0,
        "rangeSemitones": semitones,
        "windows": [
            {"startMs": start, "endMs": end, "medianHz": window_median(start, end)}
            for start, end in windows
        ],
    }


def _db(energy: np.ndarray) -> float:
    """The level of the mean of some frames' energies."""
    mean = float(np.mean(energy)) if len(energy) else 0.0
    return round(float(10 * np.log10(max(mean, 10 ** (SILENCE_DB / 10)))), 1)


def _loudness(
    samples: np.ndarray, windows: list[tuple[int, int]], duration_ms: int
) -> dict:
    size = SAMPLE_RATE * FRAME_MS // 1000
    starts = np.arange(0, len(samples), size)
    squares = np.square(samples, dtype=np.float64)
    energy = np.add.reduceat(squares, starts) / np.diff(starts, append=len(samples))
    level = 10 * np.log10(np.maximum(energy, 10 ** (SILENCE_DB / 10)))
    threshold = max(np.percentile(level, 99) - SPEECH_BELOW_PEAK_DB, SPEECH_FLOOR_DB)
    speech = level > threshold

    spread = 0.0
    if speech.any():
        low, high = np.percentile(level[speech], [5, 95])
        spread = round(float(high - low), 1)

    def window_db(start: int, end: int) -> float:
        inside = slice(start // FRAME_MS, -(-end // FRAME_MS))
        # Pauses don't make speech quieter; a window without speech has its own level.
        spoken = energy[inside][speech[inside]]
        return _db(spoken if len(spoken) else energy[inside])

    return {
        "meanDb": _db(energy[speech] if speech.any() else energy),
        "rangeDb": spread,
        "windows": [
            {"startMs": start, "endMs": end, "db": window_db(start, end)}
            for start, end in windows
        ],
        "trailingOff": _trailing_off(energy, np.flatnonzero(speech), duration_ms),
    }


def _trailing_off(energy: np.ndarray, spoken: np.ndarray, duration_ms: int) -> list:
    """The ends of phrases that are much quieter than the phrase as a whole.
    `spoken` holds the indexes of the speech frames."""
    if not len(spoken):
        return []
    breaks = np.flatnonzero(np.diff(spoken) - 1 > PHRASE_GAP_MS // FRAME_MS) + 1
    spans = []
    for phrase in np.split(spoken, breaks):
        end = int(phrase[-1]) + 1
        if (end - phrase[0]) * FRAME_MS < MIN_PHRASE_MS:
            continue
        tail_start = end - TAIL_MS // FRAME_MS
        tail = phrase[phrase >= tail_start]
        if _db(energy[tail]) <= _db(energy[phrase]) - TRAILING_OFF_DB:
            spans.append(
                {
                    "startMs": tail_start * FRAME_MS,
                    "endMs": min(end * FRAME_MS, duration_ms),
                }
            )
    return spans
