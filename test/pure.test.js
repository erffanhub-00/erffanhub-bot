import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveConfig,
  roleForChat,
  isServiceMessage,
  serviceKind,
  containsLink,
  spamVerdict,
  nextRecentState,
  validateSubmission,
  submissionRateCheck,
  isDuplicatePending,
  startText,
  channelPostText,
  archiveOutcomeText,
  parseSettings,
  parseBannedWords,
  DEFAULT_BANNED_WORDS,
  LIMITS,
} from '../tgcloud/lib/pure.js';

const cfg = resolveConfig({
  OWNER_TELEGRAM_ID: 42,
  CHANNEL_ID: -1001,
  GROUP_ID: -1002,
  DB_GROUP_ID: -1003,
  RECEIPTS_GROUP_ID: -1004,
});

test('role routing: five places, control/archive win over group type', () => {
  assert.equal(roleForChat(-1001, 'channel', cfg), 'channel');
  assert.equal(roleForChat(-1002, 'supergroup', cfg), 'group');
  assert.equal(roleForChat(-1003, 'supergroup', cfg), 'control');
  assert.equal(roleForChat(-1004, 'supergroup', cfg), 'archive');
  assert.equal(roleForChat(7, 'private', cfg), 'private');
  assert.equal(roleForChat(-9999, 'supergroup', cfg), 'other');
});

test('config backward compatibility: old file-library config still resolves', () => {
  const old = resolveConfig({
    OWNER_TELEGRAM_ID: 42,
    CHANNEL_ID: -1001,
    GROUP_ID: -1002,
    DB_GROUP_ID: -1003,
    RECEIPTS_GROUP_ID: -1004,
    CARD_NUMBER: '6037',
    CHANNEL_URL: '',
    GROUP_URL: '',
    GITHUB_USER: 'erffanhub-00',
    SOCIALS: [{ label: 'x', url: 'y' }],
  });
  assert.equal(old.controlId, -1003);
  assert.equal(old.archiveId, -1004);
  assert.equal(old.channelUrl, 'https://t.me/erffan_hub');
  assert.equal(old.groupUrl, 'https://t.me/erffanhub');
  // Empty / missing config never throws and defaults safely.
  const empty = resolveConfig({});
  assert.equal(empty.ownerId, 0);
  assert.equal(resolveConfig().channelId, 0);
});

test('cleaner detects join/leave and other service messages only', () => {
  assert.equal(isServiceMessage({ new_chat_members: [{ id: 1 }] }), true);
  assert.equal(serviceKind({ left_chat_member: { id: 1 } }), 'left_chat_member');
  assert.equal(isServiceMessage({ pinned_message: { message_id: 5 } }), true);
  assert.equal(isServiceMessage({ text: 'سلام' }), false);
  assert.equal(isServiceMessage(null), false);
});

test('anti-spam: banned words and new-member links, normal talk untouched', () => {
  const now = 1_000_000_000_000;
  assert.equal(
    spamVerdict({ text: 'بیا کازینو', joinedAt: 0, now, bannedWords: DEFAULT_BANNED_WORDS }).reason,
    'banned',
  );
  assert.equal(
    spamVerdict({
      text: 'check t.me/spam',
      joinedAt: now - 60_000,
      now,
      bannedWords: [],
    }).reason,
    'new-member-link',
  );
  // Established member sharing a link is normal discussion.
  assert.equal(
    spamVerdict({
      text: 'این لینک رو ببین https://github.com/erffanhub-00',
      joinedAt: now - LIMITS.newMemberLinkBlockMs - 1,
      now,
      bannedWords: DEFAULT_BANNED_WORDS,
    }).spam,
    false,
  );
  // Unknown join time (member from before the bot) is established.
  assert.equal(
    spamVerdict({ text: 'https://example.com', joinedAt: null, now, bannedWords: [] }).spam,
    false,
  );
  assert.equal(containsLink('سلام دوستان'), false);
});

test('anti-spam: flood and repeat protection', () => {
  const now = 1_000_000_000_000;
  let recent = { times: [], hashes: [] };
  for (let i = 0; i < LIMITS.floodMax; i++) {
    recent = nextRecentState(recent, `پیام ${i}`, now - 1000 + i);
  }
  assert.equal(
    spamVerdict({ text: 'یکی دیگه', joinedAt: 0, now, bannedWords: [], recent }).reason,
    'flood',
  );
  let repeats = { times: [], hashes: [] };
  repeats = nextRecentState(repeats, 'تبلیغ تبلیغ', now - 5000);
  repeats = nextRecentState(repeats, 'تبلیغ تبلیغ', now - 4000);
  assert.equal(
    spamVerdict({ text: 'تبلیغ تبلیغ', joinedAt: 0, now, bannedWords: [], recent: repeats })
      .reason,
    'repeat',
  );
});

test('submission validation and rate limits', () => {
  assert.equal(validateSubmission('build', 'کوتاه').ok, false);
  assert.equal(validateSubmission('build', 'یک ابزار ساختم که شبکه را تست می‌کند').ok, true);
  assert.equal(validateSubmission('nope', 'متن به اندازه کافی بلند است').ok, false);
  const now = Date.now();
  assert.equal(submissionRateCheck([], now).ok, true);
  assert.equal(
    submissionRateCheck([{ status: 'pending', created_at: now }], now).ok,
    false,
  );
  const threeToday = [0, 1, 2].map(() => ({ status: 'published', created_at: now - 1000 }));
  assert.equal(submissionRateCheck(threeToday, now).ok, false);
  assert.equal(
    isDuplicatePending([{ status: 'pending', text: 'همان متن' }], 'همان متن'),
    true,
  );
});

test('texts are RTL-safe: hashtags at line ends, links on own lines', () => {
  const start = startText();
  for (const tag of ['#یاد_بگیر', '#بساز', '#ابزار', '#کمک', '#ساخته_من']) {
    const line = start.split('\n').find((l) => l.includes(tag));
    assert.ok(line && line.trimEnd().endsWith(tag), `${tag} at line end`);
  }
  const post = channelPostText({
    kind: 'build',
    text: 'ابزار تست شبکه ساختم',
    username: 'someone',
  });
  assert.ok(post.trimEnd().endsWith('#ساخته_من'));
  assert.ok(post.includes('@someone'));
  const archive = archiveOutcomeText(
    { kind: 'question', text: 'چطور شروع کنم؟', username: 'someone' },
    'published',
    { link: 'https://t.me/erffanhub/123' },
  );
  assert.ok(archive.includes('t.me/erffanhub/123'));
  assert.ok(archive.includes('#کمک'));
});

test('settings default ON, banned words fall back to defaults', () => {
  assert.deepEqual(parseSettings({}), { cleaner: true, antispam: true });
  assert.deepEqual(parseSettings({ cleaner: '0', antispam: '1' }), {
    cleaner: false,
    antispam: true,
  });
  assert.deepEqual(parseBannedWords(null), DEFAULT_BANNED_WORDS);
  assert.deepEqual(parseBannedWords('["الف","ب"]'), ['الف', 'ب']);
  assert.deepEqual(parseBannedWords('[]'), []);
});
