# Acoustic service

Measures pitch and loudness in a take. It is private: `vercel.json` gives it no
public rewrite, so only the `web` service reaches it, through the binding that
sets `ACOUSTIC_URL`
([docs](https://vercel.com/docs/services/bindings)). A binding does not
authenticate the caller, so every analysis also needs the shared secret.

## API

`POST /acoustic/analyze`, resolved against `ACOUSTIC_URL`:

```
Authorization: Bearer <ACOUSTIC_SECRET>
{"url": "<short-lived Vercel Blob download URL>"}
```

`200` answers with `Acoustics` (see `web/src/analysis/types.ts`). Errors are
`{"error": code}`:

| Status | Code | Meaning |
| --- | --- | --- |
| 400 | `bad-request` | The body is not `{"url": string}` |
| 400 | `bad-url` | Not an HTTPS address on `*.blob.vercel-storage.com` |
| 401 | `unauthorised` | Wrong or missing secret; with `ACOUSTIC_SECRET` unset, every request |
| 422 | `undecodable` | No audio could be read |
| 422 | `too-long` | Over 20 minutes (plus 5 s), or over 100 MB |
| 502 | `download-failed` | Storage did not return the file within 120 s, or sent it compressed (redirects are not followed); worth retrying |
| 503 | `busy` | Two takes are already being measured here and neither finished within 60 s; worth retrying |

`GET /acoustic/health` answers `{"status": "ok"}`.

## What is measured

- Audio is decoded to mono 16 kHz. WebM, MP4/M4A, MP3, WAV, Ogg and AAC are
  accepted, at 8 kHz or more, with exactly one audio stream and no video (cover
  art aside); anything else is `undecodable`. The download is deleted when the
  request ends.
- **Length** (`durationMs`) is the longer of the sound decoded and the span of
  its timestamps, so gaps count. The 20-minute limit applies to both. The other
  measures, windows included, describe the decoded sound.
- **Pitch** (Praat, 60-500 Hz): `medianHz`, and `rangeSemitones` between the
  5th and 95th percentiles. With no voiced sound both are 0. A 15 s window with
  under 200 ms of voiced sound has `medianHz: null`.
- **Loudness**, in dB relative to full scale (silence is -100), from 20 ms
  frames. Speech frames are those within 25 dB of the take's loud frames and
  above -60 dB. `meanDb`, `rangeDb` (5th to 95th percentile) and each window's
  `db` count speech only; a window without speech reports its own level.
- **Trailing off:** phrases are split at quiet stretches over 300 ms. In a
  phrase of at least 1.2 s, the last 600 ms is reported if it is 6 dB or more
  under the phrase as a whole.

## Develop

```sh
uv run pytest
uv run ruff check
```

Tests generate their own audio and stand in for storage.

`local.py` serves a folder of this machine in place of blob storage, for the
[evaluation harness](../web/eval/README.md). It is never the deployed entry point.

## Licence

GPL-3.0-or-later ([LICENSE](LICENSE)), because it uses Parselmouth (Praat) and
PyAV's FFmpeg build. The web app shares no code with it and talks to it over
HTTP only.
