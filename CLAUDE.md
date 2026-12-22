# CTA Post Tracker — Student Stats (Phase 1)

Internal, login-protected tool for Creator Takeoff Academy's team to track students' Instagram
posting for the 100 Post Challenge. This file is the source of truth for scope. Read it before
changing anything.

**The brief changed in October 2026** (docs/brief-2026-10.md: written briefing + Loom notes).
It is being built in phases: 1 daily data foundation (done) · 2 Student Stats rebuild (done) ·
3 Student Hub at /hub (public: leaderboards, 100 Posts, Passport, handle-change form) · 4 Heartbeat
(blocked on data access). Hub rules: exact-handle lookup only, active students only, reads via
`hub_*` SECURITY DEFINER functions; stamps (`stamps`) and rewards (`rewards`) are awarded once by
`daily_rollup()` and never removed; stamp names/texts live in src/lib/stamps.ts.
Where the sections below disagree with that brief, the brief wins.

**Team redesign, 4 Dec 2026** (Julian's Loom + demo artifact): Roster is an editable grid (8 columns,
DD.MM.YYYY dates); **Intake is the batch** (trigger `students_intake_batch` moves a student to their
intake month's batch); statuses Active / Former (`left`) / Refund (`refunded`) / Removed; reward
messages are per step in `reward_messages` (default text in `settings.reward_message`), and
`rewards.held_reason` records why a reward wasn't sent automatically (shown on the Rewards page).

**Last changes, 16 Dec 2026** (Julian's final list: docs/feedback-2026-12-16.md, which holds all Needs attention
rules). Needs attention is a case inbox: every current student has at most one case with one of nine statuses, in
five tabs. `tasks` holds the case, `task_events` every step (History, undo). `sync_tasks()` opens and moves cases by
the limits in `settings` (Settings → Needs attention), hourly (pg_cron `cta-sync-tasks`) and when the page opens;
`move_case()` / `undo_move()` are the only way to move one by hand and check the allowed moves; `student_health()`
gives Red/Yellow/Green and `attention_cases()` the list. Labels and sorting: src/lib/attention.ts. The post limit is
ignored while a profile can't be read. Renewals is gone. Averages and ranges only count students we can read.
November 2026 has no data and can't be picked anywhere (`FIRST_MONTH` in src/lib/period.ts).

## Agreed scope (₹45K build — do NOT expand without a change request)

- Scrape each active student's **public** Instagram profile **daily at 06:00 IST**
  (`settings.scrape_cron`, daily only). Students who left (`status = 'left'`) aren't scraped.
- Daily data: `follower_snapshots` (followers per student per IST day), Reel/video views in
  `post_views` for 7 days with `posts.final_views` fixed on day 7 (images/carousels have no public
  views), `posts.is_collab`, and `ranking_snapshots` (full daily ranking per board). Finished
  months are frozen into `month_stats` / `community_months` on the 8th of the next month and never
  recomputed; `month_rows(m, upto)` gives the same numbers for a running or partial month.
- Student master data: join date (`start_date`), `intake_month` (kickoff month, rounds the join
  date to the nearest 1st, editable), Heartbeat link, contract length/end, leave date.
- Count **feed posts only** (images, carousels, reels on the grid). Stories are never tracked.
  Trial Reels never count until they're on the feed; then they count from the **day they went live**
  (`liveDates` in `_shared/apify.ts`), with all the views Instagram shows. Only the profile and overflow
  passes add posts; the views pass reads known Reels by link (`live_reels()`) and never inserts.
  A carousel = 1 post. Posts counted from the student's `start_date`.
- Per student: posts this week, running total since start, streak, milestones, batch rank.
- **Streak** = consecutive weeks (Mon–Sun, IST) with ≥ `settings.streak_threshold` posts.
  The current, still-running week does not break a streak.
- **Milestones** at `settings.milestones` (default 10/25/50/75/100). Stored once with
  the date reached; never removed.
- **Leaderboard per batch**: students are only ranked against their own batch.
- **Flags**: private, not found (renamed/deleted), and scrape errors are shown, never silently
  skipped. A failed scrape never repeats the last value.
- **Team UI** (Supabase Auth, team members only): batch leaderboard, student week-by-week
  history with post links, flags list, roster (add/edit/pause/remove + CSV upload),
  re-run button, CSV export, settings.
- **Google Sheet sync** after every run: tabs Leaderboard, Weekly, Milestones, Flags
  (read-only output; overwritten each run).
- **Team tools** (added Oct 2026): Attention list (data problems + gone quiet / lost streak /
  behind pace, thresholds in settings), per-student re-scrape, manual corrections (add a missed
  post, exclude one with a reason; `posts.excluded` never counts), audit trail written by
  triggers (`audit_log`), Runs & health page, failure alert emails (Resend, optional),
  month-by-month view per student and per batch, notes / contact log per student.

## Out of scope (Phase 2 / change request — see brief dated Oct 2026)

Student-facing hub (public leaderboards, search, 100 Post page, Passport + stamps), daily
scraping, follower tracking, reel views, Heartbeat, contract data, frozen months, charts. The schema leaves room for these (`students.ig_user_id`, `posts.raw`) but none are built.

## Stack

| Part | Tool |
| --- | --- |
| Web UI | Next.js 16 (App Router) on Vercel, Tailwind v4 |
| Auth + DB | Supabase (Postgres, Auth, RLS) |
| Scheduler | Supabase `pg_cron` + `pg_net` → Edge Function |
| Scraping | Apify `apify/instagram-profile-scraper` (+ `apify/instagram-post-scraper` overflow) |
| Reporting | Google Sheets API (service account) |

All accounts are client-owned.

## Pipeline

1. `pg_cron` calls Edge Function `scrape-start`.
2. `scrape-start` creates a `scrape_runs` row and starts the Apify profile scraper for all
   active handles with a webhook to `scrape-ingest?run=<id>`.
3. `scrape-ingest` reads the dataset, matches profiles by handle, and checks the Instagram
   numeric ID against `students.ig_user_id` (a handle now owned by someone else is flagged,
   not ingested; a renamed account shows as `not_found` until the team updates the handle in the
   roster, and its history stays on the same student). It then upserts posts, writes `scrape_results` (status per student), runs the
   overflow scrape for anyone with all 12 latest posts newer than their last check, then calls
   `recompute_metrics()` and `sheets-sync`.
4. Metrics live in `student_metrics` (one row per student) and `weekly_stats`.

Metric logic lives in SQL (`recompute_metrics()` in the migration). `npm test` runs the real
migration in embedded Postgres (PGlite) and checks every rule above, plus the Apify parser in
`supabase/functions/_shared/apify.ts`. Run it after any change to either.

## Conventions

- All week and date boundaries use **Asia/Kolkata**.
- Students have a fixed UUID; the Instagram handle is a mutable attribute.
- Never hard-delete posts. Students get a status instead; the one exception is the Roster's Delete button
  (`delete_student()`, asked for by the client on 16 Dec 2026), which removes a student and all their data for good.
- Handle changes from the Hub need no approval, even to a different account: `rename-verify` only checks that the
  account exists and nobody else has it. Troubleshooting lists every change (`handle_history`).
