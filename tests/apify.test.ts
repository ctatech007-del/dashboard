import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanHandle, missingHandles, missingOutcome, normalizePost, onFeedDate, parseProfile, postType,
} from '../supabase/functions/_shared/apify.ts';

test('cleanHandle strips urls, @ and case', () => {
  assert.equal(cleanHandle('https://www.instagram.com/Travel.Riya/?hl=en'), 'travel.riya');
  assert.equal(cleanHandle(' @Riya_Goes '), 'riya_goes');
  assert.equal(cleanHandle('www.instagram.com/HerSlowTrails'), 'herslowtrails');
  assert.equal(cleanHandle('https://www.instagram.com/x_y?igsh=abc&utm_source=qr'), 'x_y');
});

test('post types', () => {
  assert.equal(postType({ type: 'Sidecar' }), 'carousel');
  assert.equal(postType({ type: 'Image' }), 'image');
  assert.equal(postType({ type: 'Video', productType: 'clips' }), 'reel');
  assert.equal(postType({ type: 'Video', productType: 'feed' }), 'video');
  assert.equal(postType({ type: 'Story' }), null);
});

test('private and not-found profiles are outcomes, not silent skips', () => {
  assert.equal(parseProfile({ username: 'a', private: true }, null).outcome, 'private');
  assert.equal(parseProfile({ username: 'a', error: 'not_found' }, null).outcome, 'not_found');
  assert.equal(parseProfile({ username: 'a', error: 'rate limited' }, null).outcome, 'error');
});

test('overflow detection: full page of new unpinned posts', () => {
  const since = new Date('2026-11-16T00:00:00Z');
  const fresh = Array.from({ length: 12 }, (_, i) => ({
    shortCode: `p${i}`, type: 'Image', timestamp: `2026-11-2${i % 5}T10:00:00Z`,
  }));
  assert.equal(parseProfile({ username: 'a', latestPosts: fresh }, since).mayOverflow, true);
  const mixed = [...fresh.slice(0, 11), { shortCode: 'old', type: 'Image', timestamp: '2026-10-01T00:00:00Z' }];
  assert.equal(parseProfile({ username: 'a', latestPosts: mixed }, since).mayOverflow, false);
  // a pinned old post must not hide an overflow
  const pinned = [{ shortCode: 'pin', type: 'Image', timestamp: '2025-01-01T00:00:00Z', isPinned: true }, ...fresh.slice(0, 11)];
  assert.equal(parseProfile({ username: 'a', latestPosts: pinned }, since).mayOverflow, true);
});

test('missing handles become not_found', () => {
  assert.deepEqual(missingHandles(['Aaa', 'bbb'], [{ username: 'aaa' }]), ['bbb']);
});

test('followers, reel views and collabs come through; images have no views', () => {
  const r = parseProfile({
    username: 'Riya', followersCount: 1520, followsCount: 300, postsCount: 41,
    latestPosts: [
      { shortCode: 'r1', type: 'Video', productType: 'clips', timestamp: '2026-11-20T10:00:00Z', videoViewCount: 1962, ownerUsername: 'riya' },
      { shortCode: 'c1', type: 'Sidecar', timestamp: '2026-11-19T10:00:00Z', ownerUsername: 'riya' },
      { shortCode: 'x1', type: 'Image', timestamp: '2026-11-18T10:00:00Z', ownerUsername: 'someone_else' },
    ],
  }, null);
  assert.deepEqual([r.followers, r.following, r.postsCount], [1520, 300, 41]);
  assert.deepEqual(r.posts.map((p) => [p.shortcode, p.views, p.is_collab]),
    [['r1', 1962, false], ['c1', null, false], ['x1', null, true]]);
  assert.equal(parseProfile({ username: 'a', private: true }, null).followers, null);
});

test('Reel views are the play count Instagram shows; the older view count is only a fallback', () => {
  const reel = { shortCode: 'r2', type: 'Video', productType: 'clips', timestamp: '2026-11-20T10:00:00Z' };
  assert.equal(normalizePost({ ...reel, videoPlayCount: 51000, videoViewCount: 12000 }, 'riya')?.views, 51000);
  assert.equal(normalizePost({ ...reel, videoViewCount: 12000 }, 'riya')?.views, 12000);
  assert.equal(normalizePost({ ...reel }, 'riya')?.views, null);
});

test('a few missing profiles are "not found"; many at once mean the run stopped early', () => {
  assert.equal(missingOutcome(1, 22).outcome, 'not_found');
  assert.equal(missingOutcome(2, 22).outcome, 'not_found');
  assert.equal(missingOutcome(6, 22).outcome, 'error');
  assert.equal(missingOutcome(3, 5).outcome, 'error');
});

test('a Trial Reel shared to the feed later counts from the day it appeared, not the day it was made', () => {
  const reel = (timestamp: string, isPinned = false) =>
    normalizePost({ shortCode: 'x', type: 'Video', timestamp, isPinned })!;
  const lastOk = '2026-12-04T00:32:00Z';          // 4 Dec 06:02 IST: the check that didn't have it
  const now = new Date('2026-12-05T00:31:00Z');   // 5 Dec 06:01 IST: the check that found it
  // Made 29 Nov, on the feed between those checks: halfway, 4 Dec 18:01 IST
  assert.equal(onFeedDate(reel('2026-11-29T08:32:20Z'), lastOk, now).posted_at, '2026-12-04T12:31:30.000Z');
  // Posted just before the last check (Instagram was slow to show it): keeps its own date
  assert.equal(onFeedDate(reel('2026-12-04T00:20:00Z'), lastOk, now).posted_at, '2026-12-04T00:20:00.000Z');
  // A first check, a just-switched account (no lastOk), a pinned post, or one older than 60 days: history
  assert.equal(onFeedDate(reel('2026-11-29T08:32:20Z'), null, now).posted_at, '2026-11-29T08:32:20.000Z');
  assert.equal(onFeedDate(reel('2026-11-29T08:32:20Z', true), lastOk, now).posted_at, '2026-11-29T08:32:20.000Z');
  assert.equal(onFeedDate(reel('2026-09-01T08:00:00Z'), lastOk, now).posted_at, '2026-09-01T08:00:00.000Z');
});
