import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heldReason, instagramHandle, istDay, matchMembers, rewardMessage, rewardText } from '../supabase/functions/_shared/heartbeat.ts';

const student = (id: string, ig: string, email: string | null = null, hb: string | null = null) =>
  ({ id, ig_handle: ig, email, heartbeat_user_id: hb, name: id });

test('instagram links in any shape become a handle', () => {
  assert.equal(instagramHandle('https://www.instagram.com/Riya.Travels/'), 'riya.travels');
  assert.equal(instagramHandle('@riya'), 'riya');
  assert.equal(instagramHandle('not a handle!'), null);
  assert.equal(instagramHandle(undefined), null);
});

test('matching: saved id, then email, then Instagram; a member is never used twice', () => {
  const members = [
    { id: 'm1', email: 'a@x.com', socialLinks: { instagram: 'instagram.com/aaa' } },
    { id: 'm2', email: 'b@x.com' },
    { id: 'm3', socialLinks: { instagram: '@ccc' } },
  ];
  const got = matchMembers([
    student('s1', 'zzz', 'A@X.com'),          // email
    student('s2', 'ccc'),                     // instagram
    student('s3', 'aaa'),                     // Instagram points at m1, already taken by email
    student('s4', 'qqq', null, 'm2'),         // saved id
  ], members);
  assert.deepEqual([...got].map(([s, m]) => [s, m.member.id, m.via]).sort(),
    [['s1', 'm1', 'email'], ['s2', 'm3', 'instagram'], ['s4', 'm2', 'id']]);
});

test('a saved id claims its member before any guess', () => {
  const got = matchMembers([student('s1', 'aaa'), student('s2', 'other', null, 'm1')],
    [{ id: 'm1', socialLinks: { instagram: 'aaa' } }]);
  assert.equal(got.get('s2')?.member.id, 'm1');
  assert.equal(got.has('s1'), false);
});

test('logins become IST days', () => {
  assert.equal(istDay('2026-10-30T19:00:00Z'), '2026-10-31');
  assert.equal(istDay('2026-10-30T18:00:00Z'), '2026-10-30');
});

test('reward message: first name, step, rich text, no HTML injection', () => {
  assert.equal(rewardMessage('Hi {name}! {step} posts <3\n\nClaim it here.', 'Riya Sharma', 15),
    '<p>Hi Riya! 15 posts &lt;3</p><p><br></p><p>Claim it here.</p>');
});

test('reward message greets both people when the name has "and" or "&"', () => {
  const hi = (name: string) => rewardMessage('Hi {first_name},', name, 10);
  assert.equal(hi('Smriti and Saksham'), '<p>Hi Smriti and Saksham,</p>');
  assert.equal(hi('Laveena & Garvit'), '<p>Hi Laveena &amp; Garvit,</p>');
  assert.equal(hi('Smriti Sharma and Saksham Gupta'), '<p>Hi Smriti and Saksham,</p>');
  assert.equal(hi('Riya Sharma'), '<p>Hi Riya,</p>');
  assert.equal(hi('Anand Kumar'), '<p>Hi Anand,</p>');
});

test('reward message saved from the Settings form (\\r\\n line breaks) keeps its blank lines', () => {
  assert.equal(rewardMessage('Hi {first_name},\r\n\r\nCongrats!\r\nSee you.', 'Riya Sharma', 10),
    '<p>Hi Riya,</p><p><br></p><p>Congrats!<br>See you.</p>');
});

test('reward message as the client wrote it: {first_name}, post number and the prize link', () => {
  const t = 'Hi {first_name},\n\nCongrats on reaching post #{step}!\n\nHere\'s your prize 🎁 👉 {claim}';
  assert.equal(rewardMessage(t, 'Riya Sharma', 30, 'https://travelamore.notion.site/p/Music?x=1&y=2'),
    '<p>Hi Riya,</p><p><br></p><p>Congrats on reaching post #30!</p><p><br></p>'
    + '<p>Here\'s your prize 🎁 👉 <a href="https://travelamore.notion.site/p/Music?x=1&amp;y=2">Click here to claim it</a></p>');
  assert.equal(rewardMessage('Hi {{first_name}}', 'Riya Sharma', 10), '<p>Hi Riya</p>');
  // {post} and {prize} from the new Settings
  assert.equal(rewardMessage('Post {post}: {prize}', 'Riya', 10, null, 'Tool List'), '<p>Post 10: Tool List</p>');
});

test('reward text per milestone: own text, default text, off, or held for a missing link', () => {
  const def = 'Hi {first_name} 👉 {claim}';
  const m = (o: object) => ({ step: 10, enabled: true, prize: 'Tool List', link: 'https://a', message: null, ...o });
  assert.equal(rewardText(m({}), def), def);
  assert.equal(rewardText(m({ message: 'Own text' }), def), 'Own text');
  assert.equal(rewardText(m({ enabled: false }), def), null);
  assert.equal(rewardText(undefined, def), null);
  assert.equal(rewardText(m({ link: null }), def), null);              // {claim} needs a link
  assert.equal(rewardText(m({ link: null, message: 'No link' }), def), 'No link');
  assert.equal(rewardText(m({}), '  '), null);
});

test('why a reward waits: auto-send off, no message set up, not on Heartbeat', () => {
  const msg = { step: 10, enabled: true, prize: null, link: 'https://a', message: 'Hi' };
  assert.equal(heldReason(false, msg, '', true), 'auto_off');
  assert.equal(heldReason(true, undefined, 'Hi', true), 'no_message');
  assert.equal(heldReason(true, msg, '', false), 'no_heartbeat');
  assert.equal(heldReason(true, msg, '', true), null);
});
