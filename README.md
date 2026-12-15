# BCBA study coach

A phone-first study app for the BCBA exam (6th edition outline): story-based concept cards, spaced-repetition quizzes, practice tests, and pop-quiz push notifications.

- Static site (no build step), deployed on Vercel.
- `content1-3.js`: the 87 concepts and their questions. In each question, the first option is the correct one; the app shuffles them.
- `config.js`: Supabase URL, publishable key and VAPID public key.
- Progress is saved per personal link (`/?k=<key>`) through Supabase RPCs `bcba_get_progress`, `bcba_save_progress`, `bcba_save_push` (tables live in the private `bcba` schema).
- `supabase/functions/bcba-pop-quiz`: sends notifications; pg_cron calls it every 15 minutes.
