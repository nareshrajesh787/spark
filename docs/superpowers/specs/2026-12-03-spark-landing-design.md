# Landing page and logo

**Chosen by the author (2026-12-03):** direction A, "the marked-up take", plus the round voice shape from direction C as Spark's logo and identity. Mockups: [directions](../../design/landing/directions.html).

## Approaches
A, the marked-up take (chosen): shows the product; depends on AI feedback being on. B, countdown: weak without a deadline. C, live microphone shape: playful, shows no coaching; its shape becomes the identity instead.

## The mark ("the bloom")
A solid disc ringed by rounded rays of uneven length, as the recording screen already draws it (`web/src/recording/Bloom.tsx`). One source component, two weights: a simplified mark (about 12-16 thick rays, legible at 16px) for the wordmark, favicon, app icons and buttons; the detailed form for large uses. Block-colour disc, coral rays; both themes.

It appears in: the wordmark everywhere (landing nav, sidebar, phone header, sign-in), favicon and home-screen icons, the shared-link preview image, and on the "Create a free account" button (mark inside the button; on hover or focus the rays turn or breathe once; still under reduced motion). A large bloom closes the page beside the final sign-up.

## Page (`/`)
Signed-in visitors are redirected to `/dashboard`. Signed-out:
1. Nav: logo, How it works, Privacy, Sign in.
2. Hero (as mockup A): "Hear what your audience hears." / "Record your talk. Spark marks the filler, the rushed line and the pause that worked, then tells you what to fix first." / Create a free account. The marked-up take: waveform, the sentence with highlights, two notes; labelled "An example"; selecting a highlight emphasises its note and waveform section (no audio claim). One orchestrated reveal on load, the only automatic motion.
3. How it works, three real steps: set up your talk; record a take; fix what matters first.
4. Talk preparation and everyday practice (practice marked as coming, since it is not built).
5. Privacy in plain words: recordings private, deletable, never used to train AI; audio is processed by AssemblyAI and text by Google to produce feedback; 18 and over.
6. Closing sign-up with the large bloom; footer with the GitHub link.

## Rules
No invented testimonials, numbers or logos; nothing claimed that is not built when it ships. Ships together with AI analysis. Statically rendered content, no new heavy dependencies, no third-party scripts; Lighthouse performance, accessibility, best practices and SEO at 90 or above on a production build. Title, description, Open Graph image, sitemap and robots. Keyboard, screen reader, reduced motion, 44px targets, phone and desktop, light and dark. Tokens only.
