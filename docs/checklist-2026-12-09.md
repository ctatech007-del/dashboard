# CTA Post Tracker: full check, 9 Dec 2026

Each item was checked on the live site and against the live data, or with the automated tests
(87 of 87 passing). ✅ works · ⚠️ works, with a note · 🔧 was wrong, fixed (see the end).

## Daily data

| | What | Result |
|---|---|---|
| ✅ | Daily update at 06:00 IST | Ran every day 1–9 Dec. Today 147 of 161 profiles read; the rest are listed on Troubleshooting |
| ✅ | Only active students are scraped | Former / Refund / Removed: 0 scraped |
| ✅ | Followers saved every day | Everyone read today has today's count. A failed profile never repeats yesterday's number |
| ✅ | Posts count from the join date | Every student's total matches their posts since joining (0 differences) |
| ✅ | Feed posts only, carousel = 1, Stories never | Images, carousels, Reels only |
| ✅ | Collabs | A post on two students' grids counts for both and is marked collab (0 missed) |
| ✅ | Reel views daily, final on day 7 | 0 Reels past day 7 without a final count; 0 final counts changed afterwards |
| ⚠️ | | 2 Reels missed today's view count (Instagram didn't list them today); their last count stays |
| ✅ | Daily leaderboard history | All 3 boards saved every day, 1–9 Dec |
| ✅ | Months frozen on the 8th | November frozen 8 Dec 06:07 (empty: nobody in the academy joined before 1 Dec) |
| ✅ | Google Sheet | Connected today; updates after every run. Tomorrow 06:00 is the first daily update into it |

## Team app (each page opened live)

| | Page | Result |
|---|---|---|
| ✅ | Leaderboard | Month / Last 7 days, top 10 + Show all, arrows = places moved since yesterday |
| ✅ | Students | 162 active, 7 former. Student page: followers chart, posts, growth, contract, Heartbeat, contact log, re-scrape |
| ✅ | Needs attention | 0 today, correct: the first check-ins can appear around 15 Dec |
| ✅ | Renewals | 0, correct: first contract ends 31 May 2027; renewals open 30 days before |
| ✅ | Viral Reels | Ranked by views, "so far" until day 7 |
| ✅ | Rewards | To send / Sent |
| ✅ | Roster | Editable grid, DD.MM.YYYY dates, Active / Former / Refund / Removed, CSV upload. Intake = batch (all 162 in Dez 2026) |
| ✅ | Troubleshooting | 14 profiles not readable: 6 private, 7 not found, 1 added today (read tomorrow) |
| ✅ | Settings | Sheet, scrape time, reward messages per step, automatic sending ON, Needs attention rules |
| ⚠️ | Alert emails | Empty: waiting for the Resend key and who should get alerts |

## Milestones, rewards, Heartbeat

| | What | Result |
|---|---|---|
| ✅ | Milestones 10/25/50/75/100 | 0 missing |
| ✅ | Rewards at 10, 15, 30, 35, 50, 55, 70, 75, 90, 100 | 0 missing. 3 reached so far, all sent (1 automatically, 2 by hand) |
| ✅ | Automatic messages only for rewards reached after switch-on | 0 sent wrongly |
| ✅ | Heartbeat | 161 of 161 linked; logins recorded today and yesterday |

## Student Hub

| | What | Result |
|---|---|---|
| ✅ | Search: exact handle only | "explorer" finds nothing, "@Explorer.Souls" finds the student |
| ✅ | Old handle still works | @__sarrojp opens @neelaamparmar |
| ✅ | Only active students | Former / Refund never found, never on the boards |
| ✅ | Boards | Growth, Viral, Posts with arrows; handles link to Instagram; countdown and "Updated" time |
| ✅ | Stamps (all 22 rules) | Checked against the data: 0 missing |
| 🔧 | Stamp dates | See below |
| ❓ | "Did you mean @…" | When a handle isn't found, the Hub suggests up to 3 close active handles. Keep it, or exact only? |

## 🔧 Fixed: stamps from before the join date

The December students were added on 28 Nov and their join date was then set to 1 Dec. Their stamps
kept the old date:

- Takeoff showed 28 Nov, so the Passport said "Member since Nov 2026" (the team app says Dec 2026).
- 11 Boarding Pass and 3 Co-Pilot stamps came from posts made 28–30 Nov, before joining, which don't count.

Now, when a join date changes, the stamps follow it: Takeoff moves to the new join day, stamps from
before joining are taken off, and everything earned since joining is given again with the right
date. After the fix, all 162 Passports say Dec 2026; the 11 Boarding Passes come back with the
student's first post after joining.
