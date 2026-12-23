// DRAFT: not reviewed by a lawyer. It describes what the code does; change it
// with the code, and `CONSENT_VERSION` with any change of substance.
import type { Metadata } from "next";
import { connection } from "next/server";
import { MONTHLY_AUDIO_MINUTES } from "@/analysis/allowance";
import { mailConfig } from "@/mail/send";
import { Contact, LegalPage, Section } from "@/legal/LegalPage";

export const metadata: Metadata = { title: "Privacy · Spark" };

export default async function PrivacyPage() {
  // Read the environment per request, not once at build time.
  await connection();

  return (
    <LegalPage title="Privacy">
      <p>
        Spark is a speaking coach: you record a talk and it tells you what to
        work on. This page says what Spark keeps, who else handles it, and how
        to delete it.
      </p>

      <Section title="What is collected">
        <ul>
          <li>
            Your account: name, email address and date of birth. With a
            password, only a scrambled form of it is kept. With Google, your
            profile picture’s address and the keys Google gives us, encrypted.
          </li>
          <li>
            Signing in: your IP address and browser details, for your session
            and to limit repeated attempts.
          </li>
          <li>
            Your talks: titles, descriptions, audiences, goals, scripts, dates,
            and anything you note after the day.
          </li>
          <li>
            Your recordings, their length, and for a practice session, which
            prompt you were given.
          </li>
          <li>
            Feedback: the words written down from a recording, measurements such
            as pace, pauses, fillers, pitch and loudness, the judgments and
            notes, whether you found each fix right, your questions to the coach
            and its answers, and predicted audience questions.
          </li>
          <li>
            Usage: how much audio was analysed and what it cost, to enforce
            limits such as {MONTHLY_AUDIO_MINUTES} minutes a month.
          </li>
          <li>Your weekly practice goal, when you set one.</li>
          <li>That you agreed to these pages, which version, and when.</li>
        </ul>
        <p>
          Spark does not try to work out your emotions or who you are from your
          voice.
        </p>
      </Section>

      <Section title="Who else handles it">
        <ul>
          <li>
            Vercel hosts Spark, stores recordings in private storage, runs the
            service that measures your audio and keeps server logs. Spark does
            not put your talks, transcripts or email address in its logs.
          </li>
          <li>Neon hosts the database.</li>
          {mailConfig(process.env) && (
            <li>
              Resend receives your email address to send the links that confirm
              it or reset your password.
            </li>
          )}
          <li>
            AssemblyAI, when feedback is on, receives a recording’s audio and
            writes down the words. Spark asks it to delete its transcript once
            your results are saved.
          </li>
          <li>
            Google, when feedback is on, receives the words and measurements,
            with your talk’s details, audience, goals and script, to judge the
            take, or for a practice session, with what you were asked to do. It
            also receives what you ask the coach, and your talk when you ask for
            likely questions. Google also handles signing in with Google, if you
            choose it.
          </li>
        </ul>
        <p>
          Spark does not use your recordings to train AI, and does not let these
          companies use them to train theirs. They may keep data for a limited
          time under their own terms, for example to detect abuse. They may
          process it in the United States or other countries.
        </p>
        <p>Spark sells nothing about you and shows no adverts.</p>
      </Section>

      <Section title="How long it is kept">
        <p>
          Your recordings, talks and feedback are kept until you delete them.
          AssemblyAI’s copy of a transcript is normally deleted as soon as the
          results are saved; if a run fails it can stay for a few days so that
          you can try again without starting over.
        </p>
      </Section>

      <Section title="Deleting">
        <p>
          Delete a take or a talk where you see it, or your whole account in
          Settings. That removes the recordings, their transcripts and feedback,
          and, for an account, your details.
        </p>
        <p>Some records last a while longer, without your name or email:</p>
        <ul>
          <li>
            usage and cost records, under a random account number, for about two
            months, so that spending limits hold;
          </li>
          <li>
            short-lived records of uploads, sign-in attempts and deleted
            accounts, used to clean up and to stop abuse;
          </li>
          <li>
            copies in the database’s recovery history, until it rolls over.
          </li>
        </ul>
        <p>
          An account that signs in with Google and never gives a date of birth
          is deleted after about a day.
        </p>
      </Section>

      <Section title="Cookies and browser storage">
        <p>
          Spark uses cookies only to sign you in and keep you signed in. Your
          choice of theme and keyboard shortcut is remembered in your browser.
          There are no advertising or analytics cookies and no trackers.
        </p>
      </Section>

      <Section title="Age, and the AI coach">
        <p>
          Spark is for people 18 and older. The coach is an AI. It can be wrong,
          and it is not a substitute for a human coach, teacher or therapist.
        </p>
      </Section>

      <Section title="Your choices">
        <p>
          You can ask for a copy of what is held about you, or for it to be
          corrected or deleted. If these pages change in substance, Spark asks
          you to agree again.
        </p>
      </Section>

      <Contact />
    </LegalPage>
  );
}
