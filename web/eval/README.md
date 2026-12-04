# Evaluating the feedback

`pnpm eval` runs Spark's analysis over recordings on your machine and reports
whether the feedback can be trusted (spec 5.6):

| Check             | Passes when                                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------------------------- |
| Consistency       | the same take judged 5 times gets each level within one                                                       |
| Contrast pairs    | the stronger version ranks above the weaker on the named dimension (middle level of the repeats; a tie fails) |
| Measured features | what Spark measured is near what you counted by hand                                                          |
| Cost and latency  | reported, not judged: estimated spend and time per take                                                       |

Run it before changing a model id or a prompt, and after, and compare.

**It costs money** and sends recordings and scripts to AssemblyAI and Google.
Use only your own or openly licensed speeches, and only once AssemblyAI training
is opted out and the Gemini project is billed. Its spend does not count against
the app's monthly cap.

## Set up

1. Put recordings in `eval/audio/` (ignored by git, as is `eval/results/`).
2. Copy `manifest.example.json` to `manifest.json` and describe them. Each take
   needs `id`, `file` (inside `audio/`) and `type` (a talk type); the talk's
   details, script and time limit are optional. Commit the manifest if nothing
   in it is private, so that runs can be compared.
3. Serve the audio folder to the acoustic service, on this machine only (the
   `--with` fetches uvicorn once):

   ```sh
   cd acoustic
   EVAL_AUDIO_DIR=../web/eval/audio ACOUSTIC_SECRET=<any local value> \
     uv run --with uvicorn uvicorn local:app --host 127.0.0.1 --port 8001
   ```

## Run

The keys come from the shell. `.env.local` is not read.

```sh
cd web
export ANALYSIS_ENABLED=true
export ASSEMBLYAI_API_KEY=...  GEMINI_API_KEY=...
export ACOUSTIC_URL=http://127.0.0.1:8001  ACOUSTIC_SECRET=<the same value>
pnpm eval            # measures the audio and states the most it would spend
pnpm eval --yes      # runs it
```

Options: `--repeats 5` (2 to 20), `--manifest`, `--audio`, `--out`.
`ASSEMBLYAI_MODEL` and `GEMINI_MODEL` choose the models, as in the app.

Exit code: 0 every check passed; 1 a check failed or a take could not be judged;
2 it refused to run. Reports are written to `eval/results/` as Markdown and JSON.
They hold levels, measures, costs and times, never transcripts, scripts or keys.

Each transcript is deleted at AssemblyAI as soon as its take is done. If a run is
killed, delete what is left in the AssemblyAI dashboard. Recordings are first
uploaded to AssemblyAI; its upload docs don't say how long the uploaded file is
kept (checked 2026-12-04).

## Annotating by hand

All optional, per take, under `annotations`. Listen in an audio editor.

| Field            | Count                                             | Allowed difference |
| ---------------- | ------------------------------------------------- | ------------------ |
| `durationMs`     | length of the file                                | 500 ms             |
| `wordCount`      | words, leaving out fillers                        | 5%                 |
| `speakingWpm`    | those words over the whole length, per minute     | 5%                 |
| `fillers`        | um, uh, set-off "like", "so", "you know", repeats | 1 or 20%           |
| `pauses`         | silences of 0.4 s or more between words           | 1 or 20%           |
| `medianHz`       | median pitch, from Praat                          | 10%                |
| `rangeSemitones` | 5th to 95th percentile of pitch, from Praat       | 1.5                |

## Limits

- Judging is repeated on one transcript, so it measures the judge, not the
  transcriber. Delivery is computed from measurements and cannot vary here.
- Spend is estimated from list prices (`src/analysis/providers/pricing.ts`).
- Latency is from this machine, without the app's queueing.
- Rank agreement with competition judges (spec 5.6, phase 2) is not built.
