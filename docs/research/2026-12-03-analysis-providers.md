# AI analysis providers (checked 2026-12-03; not legal advice)

Gathered by a research pass over official pages. The two blockers were re-read
separately. Re-read any legal text before quoting it in a privacy notice.

## Blockers

- **Gemini API: 18+ only.** "You must be 18 years of age or older to use the
  APIs", and not to be used in an app "directed towards or is likely to be
  accessed by individuals under the age of 18" (effective 2026-03-23,
  https://aistudio.google.com/docs/terms). Re-checked. Unpaid use lets Google
  use content to improve products, with human review; paid use does not.
  Spark's spec has a 13+ floor and defaults to Gemini.
- **AssemblyAI trains on customer data by default.** Free accounts cannot opt
  out; paid accounts can, for new requests only
  (https://www.assemblyai.com/docs/data-controls.md, ToS 4.3 and 4.6). Re-checked.
  Spark promises recordings are never used to train AI.

## Transcription

| Provider | Price | Fillers | Notes |
|---|---|---|---|
| AssemblyAI STT-3.7 | $0.21/h; $50 free credit | `disfluencies` | word times; delete API; privacy policy: no known collection under 16 |
| AssemblyAI Universal-2 | $0.15/h | `disfluencies` (English, fillers only) | |
| Deepgram Nova-3 | $0.0043/min; $200 credit | `filler_words=true` | trains unless `mip_opt_out=true` per request; terms 18+ or consent age |
| Groq Whisper | $0.04/h to $0.111/h | none documented | no retention by default; account holder 18+ |

Sources: https://www.assemblyai.com/pricing, https://deepgram.com/pricing,
https://console.groq.com/docs/speech-to-text.

## Language models (per million tokens, input / output)

| Model | Price | Under-18 terms |
|---|---|---|
| Gemini Flash family | $0.10-0.75 / $0.40-3.75 | not allowed |
| `claude-haiku-5-5` | $0.10 / $0.50 (prompts to 100k) | allowed with safeguards (age checks, moderation, monitoring, disclosure) |
| `claude-sonnet-5-5` | $2 / $10 | same |
| `gpt-6-luna` | $0.10 / $0.50 | parent or guardian consent; zero retention under the digital-consent age |

Sources: https://aistudio.google.com/docs/pricing,
https://platform.claude.com/docs/en/about-claude/pricing,
https://developers.openai.com/api/docs/pricing. The evaluation harness (spec
5.6) still decides the model.

Estimated cost of a 20-minute take: about $0.07 transcription plus well under
a cent for a small language model. Token counts are assumptions.

## Vercel Workflow (installed 5.8.2)

Steps retry 3 times by default; save the transcription job id in its own step to
avoid paying twice; pass ids rather than transcripts; consider
`experimental_retention: 0`; check run ownership on any streaming route.
Hobby: 50k events a month, 300 s per function, non-commercial use only.

## Pitch and loudness

- Parselmouth (GPLv3+, ~11 MB, already installed). The public repo needs a
  GPLv3 licence for `acoustic/` if kept.
- librosa (ISC) measured 406 MB with dependencies against a 500 MB limit.
- Neither Praat nor libsndfile should be assumed to read webm or AAC: decide how
  audio is decoded (browser-side WAV, or an LGPL FFmpeg build).

## Not verified

AssemblyAI use by people aged 13-15; filler accuracy of any vendor; librosa
runtime and cold start; law on users aged 13-17.
