# Spark on desktop, and upload limits

**Status:** awaiting approval
**Extends:** [2026-12-02-spark-design.md](2026-12-02-spark-design.md) (replaces "mobile-first layouts that scale up to desktop" in section 8)
**Mockups:** [docs/design/desktop/directions.html](../../design/desktop/directions.html), direction A

## Why

On a laptop Spark is a narrow phone column. It should behave like a website made
for a wide screen: its own layout, navigation and abilities. The site also goes
public as soon as `main` auto-deploys, so uploads need limits first.

Done means: a visitor on a laptop sees a dashboard and a talk workspace that
could not be mistaken for a phone screen, the phone experience is unchanged, and
no one can fill the free storage allowance.

## Not in this work

AI feedback, practice and progress features, waveforms of saved takes, a
teleprompter or large-script mode, editing talk details other than the script,
and a separate tablet design.

## Approaches

| | Direction | Trade-off |
|---|---|---|
| **A (chosen)** | Persistent sidebar, dashboard home, three-part talk workspace | Most to build; has room for feedback, practice and progress |
| B | Studio: opens into one talk, like an audio editor | No overview; nowhere natural for practice or progress |
| C | Countdown planner as home | Depends on a plan feature that does not exist; weak without a talk date |

How it is built (builder's call): one app and one set of routes, with the layout
chosen by window width. A separate desktop site or device detection would
duplicate screens and guess wrongly.

## Layout rule

- **1024px and wider:** desktop layout.
- **Narrower:** today's layout, unchanged.
- Crossing the boundary (resizing, rotating) must never lose a recording in
  progress, a pending save or typed text.
- Both themes, same colours and type as the phone design.

## Screens (desktop)

**Shell.** Left sidebar on every signed-in page: Dashboard, Talks, Settings, and
a New talk button. Practice and Progress appear as "soon" and are not links.

**Dashboard** (`/dashboard`, the new signed-in home; narrower screens show
today's talk list there).
- Next talk: the nearest talk dated today or later, otherwise the newest talk.
  Shows countdown, audience, time limit, last take length, Record a take, Open.
- Last 7 days, in the viewer's time zone: takes, minutes spoken, takes per day.
  Deleted takes do not count.
- Talks table: title, countdown, number of takes, last length against limit.
- Recent takes: the five newest across talks, playable.
- No talks yet: one panel inviting the first talk. No takes yet: zeros with a
  prompt to record, not an empty chart.

**Talks** (`/talks`): the same table, full width.

**Talk workspace** (`/talks/[id]`).
- Left, wide: the script, with word count and estimated time aloud at 140 words
  a minute. Notes (description, audience, goals) below it.
- Right: the recorder, then the takes list.
- Recording happens in place, so the script stays readable while speaking.
- **Edit script:** in place, Save or Cancel, same 50,000-character cap; leaving
  with unsaved changes asks first. Saved takes are not changed. (Plan 2 must
  record which script a take was analysed against.)
- **Compare two takes:** pick two; see them side by side with players, date,
  length, and each length against the time limit.
- **Drag and drop:** dropping an audio file on the recorder uploads it, with the
  same checks as choosing a file. A file dropped elsewhere on the page must not
  navigate away.
- **Shortcut:** `R` starts and stops recording. Ignored while typing, with a
  modifier key held, or while a confirmation is open. Shown on the button.

**New talk:** two columns, details beside a large script box.
**Settings:** inside the shell.
**Sign in, sign up, date of birth:** split screen, a brand panel beside the form.

## Upload limits (all screens)

| Limit | Per account | Whole site |
|---|---|---|
| Stored audio | 150 MB | 800 MB (free allowance is 1 GB) |
| Uploads started per 24 hours | 20 | 60 (free allowance is about 2,000 a month) |

- Checked by the server before it issues an upload token. The token allows no
  more than the size declared, and that size is held against both limits at once
  so parallel requests cannot overshoot.
- An upload that never becomes a take is deleted by the daily clean-up, which
  then releases its share. No storage listing is needed.
- A refusal says which limit was reached and what helps (delete takes, or try
  tomorrow). The recording stays on screen and can be retried.
- Deleting takes, talks or the account releases the space.

## Constraints

Free tiers only; no new paid service; keyboard and screen-reader access as in the
main spec; nothing sent to the browser that the phone version keeps on the server
(storage paths in particular).

## Checking it

Unit tests for the limits (including two requests at once), script editing
ownership, and the dashboard figures. End-to-end runs on a desktop browser and
the iPhone profile, including a resize during recording. A browser review of
both layouts in both themes.
