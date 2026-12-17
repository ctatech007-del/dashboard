// Apify webhook target, in up to three passes per run:
//   phase=profiles → ingest profiles; start the overflow pass if anyone posted more than 12 posts
//   phase=overflow → ingest extra posts
//   phase=views    → ingest Reel play counts (the profile scraper no longer returns views). Reads the
//                    Reels we already count by their own link; it never adds posts.
// The last pass ends in finalize(): metrics, daily rollup, Google Sheet sync.
import { FUNCTION_SECRET, authorized, datasetItems, db, errorText, fnUrl, json, startActor } from '../_shared/env.ts';
import { alert } from '../_shared/alert.ts';
import {
  cleanHandle, missingHandles, missingOutcome, liveDates, normalizePost, parseProfile,
  type KnownPost, type NormalizedPost, type Outcome, type RawPost, type RawProfile,
} from '../_shared/apify.ts';

// Supabase's runtime: keeps the function alive for work that goes on after the answer.
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

const POST_ACTOR = 'apify~instagram-post-scraper';
const REEL_ACTOR = 'apify~instagram-reel-scraper';
// Why a Trial Reel saved on 16 Dec 2026 doesn't count; it counts again once it's on the feed.
const NOT_ON_FEED = 'Trial Reel, not on the feed';

interface Student {
  id: string; ig_handle: string; ig_user_id: string | null; start_date: string;
}

Deno.serve(async (req) => {
  if (!authorized(req)) return json({ error: 'unauthorized' }, 401);
  const url = new URL(req.url);
  const runId = url.searchParams.get('run');
  const phase = url.searchParams.get('phase') ?? 'profiles';
  if (!runId) return json({ error: 'missing run' }, 400);

  const event = await req.json().catch(() => null);
  const resource = event?.resource;
  const succeeded = event?.eventType === 'ACTOR.RUN.SUCCEEDED' && resource?.defaultDatasetId;

  // A run that already finished is left alone: Apify sends a webhook again when an answer took too long.
  const { data: run } = await db.from('scrape_runs').select('status').eq('id', runId).single();
  if (run?.status === 'done') return json({ run: runId, skipped: 'already finished' });

  // Answer right away and do the work after, so Apify doesn't send the same data twice.
  EdgeRuntime.waitUntil(work(runId, phase, succeeded ? resource : null, url.searchParams.get('warning')));
  return json({ run: runId, phase }, 202);
});

async function work(runId: string, phase: string, resource: { defaultDatasetId: string } | null, earlier: string | null) {
  try {
    if (phase === 'profiles') {
      await ingestProfiles(runId, resource);
    } else if (phase === 'overflow') {
      if (resource) await ingestOverflow(runId, resource.defaultDatasetId);
      const warning = resource ? null : 'Overflow scrape failed; counts may be short';
      if (!await startViews(runId, warning)) await finalize(runId, warning);
    } else if (phase === 'views') {
      const complete = resource && await ingestViews(runId, resource.defaultDatasetId);
      await finalize(runId, earlier
        ?? (complete ? null : 'Reel views could not be read today; Most Viral uses yesterday’s counts'));
    }
  } catch (e) {
    await db.from('scrape_runs').update({
      status: 'failed', error: errorText(e), finished_at: new Date().toISOString(),
    }).eq('id', runId);
    await alert('Scrape failed', `A scrape stopped part-way, so some numbers may be out of date.\n\n${errorText(e)}`);
  }
}

/** The run's students: everyone active, or just the ones a single-student re-scrape asked for. */
async function activeStudents(runId: string): Promise<Student[]> {
  const { data: run } = await db.from('scrape_runs').select('student_ids').eq('id', runId).single();
  let query = db.from('students')
    .select('id, ig_handle, ig_user_id, start_date').eq('status', 'active');
  if (run?.student_ids?.length) query = query.in('id', run.student_ids);
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

async function ingestProfiles(runId: string, resource: { defaultDatasetId: string } | null) {
  await db.from('scrape_runs').update({ status: 'ingesting' }).eq('id', runId);
  const students = await activeStudents(runId);

  if (!resource) {
    // Whole run failed: every student gets a visible error for this run, nothing is carried over.
    await writeResults(runId, students.map((s) => ({
      student_id: s.id, outcome: 'error', detail: 'Scrape run failed', new_posts: 0,
    })));
    return finalize(runId, 'Apify run did not succeed');
  }

  const { data: metrics } = await db.from('student_metrics').select('student_id, last_ok_scrape_at');
  const lastOk = new Map((metrics ?? []).map((m) => [m.student_id, m.last_ok_scrape_at]));
  // How far back to look: since the last good scrape; on a first scrape or a single-student re-scrape,
  // since the join date, so a join date moved earlier picks up the older posts.
  const { data: run } = await db.from('scrape_runs').select('student_ids').eq('id', runId).single();
  const since = (s: Student) => (run?.student_ids?.length ? null : lastOk.get(s.id)) ?? s.start_date;
  const byHandle = new Map(students.map((s) => [cleanHandle(s.ig_handle), s]));

  const items = await datasetItems<RawProfile>(resource.defaultDatasetId);
  const saved = await savedPosts(students.map((s) => s.id));
  const results: ResultRow[] = [];
  const snapshots: Record<string, unknown>[] = [];
  const overflow: Student[] = [];

  for (const item of items) {
    const handle = cleanHandle(item.username ?? item.inputUrl ?? '');
    const student = byHandle.get(handle);
    if (!student) continue; // not one of ours (e.g. handle removed mid-run)

    const parsed = parseProfile(item, new Date(since(student)));

    // Same handle, different Instagram account → someone else now owns this handle.
    if (parsed.igUserId && student.ig_user_id && parsed.igUserId !== student.ig_user_id) {
      results.push({ student_id: student.id, outcome: 'error', new_posts: 0,
        detail: 'Handle now belongs to a different Instagram account: check for a rename' });
      continue;
    }
    if (parsed.igUserId && !student.ig_user_id) {
      await db.from('students').update({ ig_user_id: parsed.igUserId }).eq('id', student.id);
    }
    // A post that went on the feed after the last good check (a Trial Reel shared later) counts from then.
    // Not when the account was just taken over: its older posts are history, not new.
    const now = new Date();
    const feedCheck = student.ig_user_id ? lastOk.get(student.id) ?? null : null;

    let added = 0;
    if (parsed.outcome === 'ok') {
      const had = saved[student.id];
      const rise = parsed.postsCount !== null && had.posts_count !== null ? parsed.postsCount - had.posts_count : null;
      const known = had.posts.filter((p) => p.excluded_reason !== NOT_ON_FEED);
      parsed.posts = liveDates(parsed.posts, known, feedCheck, rise, now);
      added += await trialsNowLive(parsed.posts,
        new Map(had.posts.filter((p) => p.excluded_reason === NOT_ON_FEED).map((p) => [p.shortcode, p.id])));
      if (parsed.followers !== null) {
        snapshots.push({ student_id: student.id, day: today(), followers: parsed.followers,
          following: parsed.following, posts_count: parsed.postsCount, run_id: runId });
      }
      added += await savePosts(student.id, parsed.posts, runId);
      if (parsed.mayOverflow) overflow.push(student);
    }
    results.push({ student_id: student.id, outcome: parsed.outcome, detail: parsed.detail,
      new_posts: added });
  }

  const missing = missingHandles(students.map((s) => s.ig_handle), items);
  const why = missingOutcome(missing.length, students.length);
  for (const h of missing) {
    const s = byHandle.get(h)!;
    results.push({ student_id: s.id, outcome: why.outcome, new_posts: 0, detail: why.detail });
  }
  await writeResults(runId, results);
  if (snapshots.length) {
    const { error } = await db.from('follower_snapshots')
      .upsert(snapshots, { onConflict: 'student_id,day' });
    if (error) throw error;
  }

  if (overflow.length) {
    const oldest = overflow
      .map(since)
      .sort()[0];
    await startActor(POST_ACTOR, {
      username: overflow.map((s) => s.ig_handle),
      onlyPostsNewerThan: String(oldest).slice(0, 10),
      resultsLimit: 100,
    }, fnUrl('scrape-ingest', { run: runId, phase: 'overflow' }));
    return { run: runId, profiles: items.length, overflow: overflow.length };
  }
  return await startViews(runId, null) ?? finalize(runId, null);
}

interface Saved {
  posts: (KnownPost & { id: number; excluded_reason: string | null })[]; posts_count: number | null;
}

/** What we already have, per student: their posts and Instagram's post total at the last good check. */
async function savedPosts(ids: string[]): Promise<Record<string, Saved>> {
  const { data, error } = await db.rpc('saved_posts', { ids });
  if (error) throw error;
  return data;
}

/** A saved Trial Reel that is on the feed now counts from its live date, and its views are read afresh. */
async function trialsNowLive(posts: NormalizedPost[], trials: Map<string, number>) {
  let n = 0;
  for (const p of posts) {
    const id = trials.get(p.shortcode);
    if (!id) continue;
    const { error } = await db.from('posts').update({
      posted_at: p.posted_at, raw: p.raw, is_collab: p.is_collab, excluded: false, excluded_reason: null,
      views: null, final_views: null, views_final_at: null,
    }).eq('id', id);
    if (error) throw error;
    n++;
  }
  return n;
}

/** The live Reels whose views aren't final yet, for everyone in this run. */
async function liveReels(runId: string) {
  const { data: run } = await db.from('scrape_runs').select('student_ids').eq('id', runId).single();
  const { data, error } = await db.rpc('live_reels', { ids: run?.student_ids?.length ? run.student_ids : null });
  if (error) throw error;
  return data as { student_id: string; shortcode: string; url: string }[];
}

/** Starts reading today's play counts, one link per live Reel. Returns null (go straight to finalize) when there are none. */
async function startViews(runId: string, warning: string | null) {
  const links = [...new Set((await liveReels(runId)).map((r) => r.url))];
  if (!links.length) return null;
  await startActor(REEL_ACTOR, { username: links },
    fnUrl('scrape-ingest', { run: runId, phase: 'views', ...(warning ? { warning } : {}) }));
  return { run: runId, views: links.length };
}

/** Saves today's play counts for Reels we already count. False when most of them didn't come back. */
async function ingestViews(runId: string, datasetId: string) {
  const reels = await liveReels(runId);
  const views = new Map<string, number>();
  for (const item of await datasetItems<RawPost>(datasetId)) {
    const post = normalizePost(item);
    if (post && post.views !== null) views.set(post.shortcode, post.views);
  }
  const items = reels.filter((r) => views.has(r.shortcode))
    .map((r) => ({ student_id: r.student_id, shortcode: r.shortcode, views: views.get(r.shortcode) }));
  if (items.length) {
    const { error } = await db.rpc('record_views', { d: today(), items });
    if (error) throw error;
  }
  return items.length >= reels.length / 2;
}

/** Extra feed posts of students who posted more than the profile scraper returns. */
async function ingestOverflow(runId: string, datasetId: string) {
  const students = await activeStudents(runId);
  const byHandle = new Map(students.map((s) => [cleanHandle(s.ig_handle), s]));
  const items = await datasetItems<RawPost>(datasetId);

  const grouped = new Map<string, NormalizedPost[]>();
  for (const item of items) {
    // A collab Reel is owned by someone else: fall back to the profile it was found on.
    const s = byHandle.get(cleanHandle(item.ownerUsername ?? '')) ?? byHandle.get(cleanHandle(item.inputUrl ?? ''));
    const post = normalizePost(item, s ? cleanHandle(s.ig_handle) : undefined);
    if (!s || !post) continue;
    grouped.set(s.id, [...(grouped.get(s.id) ?? []), post]);
  }
  for (const [studentId, posts] of grouped) {
    const added = await savePosts(studentId, posts, runId);
    if (added) {
      const { data } = await db.from('scrape_results').select('new_posts')
        .eq('run_id', runId).eq('student_id', studentId).single();
      await db.from('scrape_results').update({ new_posts: (data?.new_posts ?? 0) + added })
        .eq('run_id', runId).eq('student_id', studentId);
    }
  }
}

async function savePosts(studentId: string, posts: NormalizedPost[], runId: string) {
  if (!posts.length) return 0;
  const { data, error } = await db.from('posts')
    .upsert(posts.map((p) => ({ ...p, student_id: studentId, first_seen: runId })),
      { onConflict: 'student_id,shortcode', ignoreDuplicates: true })
    .select('id');
  if (error) throw error;

  // Today's view count for every Reel/video we saw, new or not (final after day 7).
  const views = posts.filter((p) => p.views !== null)
    .map((p) => ({ student_id: studentId, shortcode: p.shortcode, views: p.views }));
  if (views.length) {
    const { error: viewsError } = await db.rpc('record_views', { d: today(), items: views });
    if (viewsError) throw viewsError;
  }
  return data?.length ?? 0;
}

/** Today's date in IST: daily rows (followers, views, rankings) are keyed by it. */
function today(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

interface ResultRow {
  student_id: string; outcome: Outcome; detail?: string | null; new_posts: number;
}

async function writeResults(runId: string, rows: ResultRow[]) {
  if (!rows.length) return;
  const { error } = await db.from('scrape_results')
    .upsert(rows.map((r) => ({ ...r, run_id: runId })), { onConflict: 'run_id,student_id' });
  if (error) throw error;
}

async function finalize(runId: string, warning: string | null) {
  const { error } = await db.rpc('recompute_metrics');
  if (error) throw error;
  // Daily leaderboard snapshot, final Reel views, collabs and month freezing.
  const { error: rollupError } = await db.rpc('daily_rollup');
  if (rollupError) throw rollupError;

  const { count } = await db.from('scrape_results').select('*', { count: 'exact', head: true })
    .eq('run_id', runId).eq('outcome', 'ok');
  const { data: run } = await db.from('scrape_runs').update({
    status: 'done', profiles_ok: count ?? 0, error: warning,
    finished_at: new Date().toISOString(),
  }).eq('id', runId).select('profiles_total, trigger').single();

  // The Hub caches its pages; clear them now so everyone sees today's numbers right away instead of
  // yesterday's page until it refreshes (the "changed in the middle of the day" the client saw).
  const app = Deno.env.get('APP_URL');
  if (app) {
    await fetch(`${app}/api/revalidate`, { method: 'POST', headers: { 'x-function-secret': FUNCTION_SECRET } })
      .then(async () => { await fetch(`${app}/hub`).catch(() => null); })   // warm the home page
      .catch(() => null);
  }

  // Sheet sync is best-effort: a Sheets outage must not fail the scrape.
  const sync = await fetch(fnUrl('sheets-sync'), { method: 'POST' }).catch((e) => e);
  // "ok" only when the Sheet was really written; a sync with no Sheet set up says so
  const sheet = sync instanceof Response
    ? (sync.ok
      ? await sync.json().then((b) => b?.skipped ? `skipped: ${b.skipped}` : 'ok').catch(() => 'ok')
      : `${sync.status} ${(await sync.text()).slice(0, 300)}`)
    : String(sync);
  await db.from('scrape_runs').update({ sheet_status: sheet }).eq('id', runId);

  const total = run?.profiles_total ?? 0;
  const missed = total - (count ?? 0);
  if (warning || missed > 0) {
    await alert(`${missed} of ${total} profiles couldn't be read`,
      `The ${run?.trigger ?? ''} scrape finished, but ${missed} of ${total} profiles couldn't be read.` +
      `${warning ? `\n\n${warning}` : ''}\n\nOpen Attention in the tracker to see who and what to do.`);
  }
  return { run: runId, ok: count, sheet };
}
