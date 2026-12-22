# CTA Post Tracker: final check, 21 Dec 2026

Checked on the live app and the live data on 21 Dec, after the 06:00 update. ✅ works · ⚠️ works, with a note
for the team · ❌ not done.

## Live is the same as the code

| | What | Result |
| --- | --- | --- |
| ✅ | Website | Live build (18 Dec) is the same code as GitHub `main` (214d785) |
| ✅ | Database | All 28 updates applied, none missing |
| ✅ | Server functions | All 6 live functions match the code |
| ✅ | Automatic tests | 92 of 92 pass; no type or lint errors; build works |

## Daily update and scraping rules

| | Rule | Result |
| --- | --- | --- |
| ✅ | Every day at 06:00 IST | Ran all 7 of the last 7 days, no errors, Google Sheet updated each time |
| ✅ | Only active students are scraped | 0 former / refund / removed scraped; 0 active students skipped |
| ✅ | Unreadable profiles are shown, never skipped | Today 153 of 163 read: 6 private, 4 not found (Troubleshooting) |
| ✅ | Followers saved daily; a failed read never repeats yesterday's number | 0 missing, 0 repeated |
| ✅ | Feed posts only (images, carousels, Reels, videos); a carousel = 1 | No other types stored; 0 duplicates |
| ✅ | Trial Reels never count until on the feed | 273 Trial Reels kept out ("not on the feed") |
| ✅ | Posts counted from the join date | Every active student's total matches their posts since joining (0 differences) |
| ✅ | Reel views for 7 days, final on day 7 | Views saved today for 378 Reels; every current student's Reel past day 7 has its final count |
| ✅ | Images and carousels have no views | 0 with views |
| ✅ | Collabs count for both students | 189 collab posts |
| ✅ | Leaderboard history saved daily | All 3 boards saved every day; nobody inactive on the boards |
| ✅ | Milestones 10 / 25 / 50 / 75 / 100 | 0 missing |
| ✅ | Stamps follow the join date | 0 before joining for current students |

## Reward messages

| | What | Result |
| --- | --- | --- |
| ✅ | Automatic messages | On since 21 Dec 03:06 IST. From now on every reward goes out by itself at the next send after the 06:00 update (08:45 IST) |
| ✅ | Nothing waiting | All rewards reached up to 20 Dec were marked as sent by hand on 21 Dec (24 students). The button only marks them; it doesn't send a message, so the app can't show that these students got one. 0 failed automatic sends |
| ✅ | Messages per step | 10, 15, 30 and 35 each have their text, prize and link |
| ✅ | Never twice, never for former students | Built into the sender; 0 sent wrongly |
| ⚠️ | Steps 50, 55, 70, 75, 90 and 100 | No message set up yet, so these rewards wait on the Rewards page instead of going out by themselves. Most posts so far: 28 (22 Dec). Set them up in Settings before someone reaches 50 |
| ⚠️ | 4 students left the Heartbeat community | harshstan.9, thatssorutuja, jitikaj, frost.afterhours (last login 8–12 Dec). Still Active in the Roster; a reward message can't reach them on Heartbeat. Team to check |

## Julian's final list (16 Dec)

| | Item | Result |
| --- | --- | --- |
| ✅ | Overview: "Top Reels" | Done |
| ✅ | Overview: 6 months always shown, orange bars, current month highlighted | Done |
| ✅ | Overview: ranges and averages only for students we can read | Done |
| ✅ | Overview: "The current month is incomplete" removed | Done |
| ✅ | Students: New this month, Member since; Last contact and "active · former" removed | Done |
| ✅ | Leaderboard: no November anywhere; a minus for "no change" | Done |
| ✅ | Troubleshooting: handle changes without approval, overview of every change | Done |
| ✅ | Rewards: Undo for rewards sent by hand | Done |
| ✅ | Roster: delete for good | Done (asks first) |
| ✅ | Settings: Google Sheet link; General / Needs attention switch at the top | Done |
| ✅ | Student page: name once, no "Top Reel", contact log without mood | Done |
| ✅ | Student page: Best Reels static | Done, live since 22 Dec (was still a closed drop-down before) |
| ✅ | "Updated" | Shows the last full daily update; a re-scrape of one student doesn't change it |
| ✅ | Renewals page | Deleted |
| ✅ | Needs attention: case inbox, 9 statuses, 5 tabs, allowed moves, undo, notes, history | Done and tested live 18 Dec |
| ❌ | One team login: hello@creatortakeoff.com | Not created yet: Supabase → Authentication → Users → Invite user |

## Pages

All 30 team and Hub pages load without errors (21 Dec).
