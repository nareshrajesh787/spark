# Turning on AI feedback

Feedback on takes is built, and its variables are set in Vercel Production. It
is off wherever `ANALYSIS_ENABLED` is not `true`: nothing is sent to any provider
and the app shows no trace of it. The coach chat and predicted questions follow
the same switch and share the monthly cap.

## Before

- AssemblyAI: model training opted out for the account, and a payment method set.
- Google: the Gemini key belongs to a **billed** project (unpaid use may be used
  for training).
- Set the variables below **before merging** the analysis branch: the code on
  `main` before it ignores them, and the merge's build applies migration 0005
  and starts with analysis on, so the landing page never promises feedback that
  is off. Check that build's log says
  `Production migration: the database is up to date.`

## Vercel variables

Project `spark`, Settings, Environment Variables, **Production only**. Preview
and production share the database and previews don't migrate it, so leave
analysis off there.

| Name | Value |
| --- | --- |
| `ASSEMBLYAI_API_KEY` | the AssemblyAI key; mark as sensitive |
| `GEMINI_API_KEY` | the Gemini key of the billed project; mark as sensitive |
| `ACOUSTIC_SECRET` | a new random value (`openssl rand -base64 32`); sensitive. Both the `web` and `acoustic` services read it, and they must get the same one |
| `ANALYSIS_MONTHLY_CAP_USD` | estimated provider spend allowed per calendar month (UTC). `5` is also the default; `0` allows nothing |
| `ANALYSIS_ENABLED` | exactly `true`. Add it last |

`CRON_SECRET` and `BLOB_READ_WRITE_TOKEN` must already be set. Don't set
`ACOUSTIC_URL`: the service binding in `vercel.json` provides it.
`ASSEMBLYAI_MODEL` and `GEMINI_MODEL` are optional; after changing one, check its
price in `web/src/analysis/providers/pricing.ts`.

Variables apply from the next deployment (the merge, or a redeploy).
To switch off again, remove `ANALYSIS_ENABLED` and redeploy.

## Mail and contact (optional)

| Name | Value |
| --- | --- |
| `CONTACT_EMAIL` | the address the privacy and terms pages give |
| `RESEND_API_KEY` | a Resend key; sensitive |
| `MAIL_FROM` | a sender on a domain verified with Resend |

Email verification and password reset are on only with both mail variables. New
password accounts must then confirm their address before a take is analysed;
older accounts are asked, not held to it.

## First take

Record about a minute on your own account on production, then check:

1. **AssemblyAI accepts `audio_end_at`.** Spark asks it to stop 5 s past the
   measured end of the file, which its docs don't speak to. If feedback fails at
   "Writing down your words" (`transcription-rejected`), this is the first
   suspect: a refusal would fail every take.
2. The steps move through to a finished result. This also proves the private
   acoustic binding, the shared secret, signed audio addresses from the real
   store and the workflow on Vercel, none of which has run on a deployment.
   `not-configured`, `acoustic-unavailable` or `acoustic-rejected` points at the
   variables or the binding (`vercel logs`). `judging-failed`, after the words
   are written, points at the Gemini key, model name or request.
3. The words are right, fillers included, and "Play this moment" plays what the
   fix is about.
4. In AssemblyAI's dashboard, the transcript is gone once the result is saved.
5. In the database, the run's `analysis_charges` row is `settled`, not
   `unknown`, with `spent_usd` of a few cents at most, and `billed_ms` empty.
   Compare with both providers' usage pages.
6. The logs hold no transcript, script or signed address.
7. The next day, the daily clean-up (`/api/cron/purge-signups`) answered 200.

Then, once:

- Check the spend lock on a Neon branch with two analyses starting at once near a
  tiny cap (the tests use PGlite, which has one connection).
- Try a long take (near 20 minutes): measuring must fit the 300 s limit.
- Run the [evaluation harness](../web/eval/README.md) on your own recordings
  before inviting others to rely on the levels.
