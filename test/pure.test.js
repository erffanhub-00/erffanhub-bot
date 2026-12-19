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
  channelDmUrl,
  previewText,
  myBuildsText,
  ARCHIVE_SECTIONS,
  channelPostText,
  archiveOutcomeText,
  withdrawnArchiveText,
  mediaOf,
  unsupportedMediaKind,
  splitText,
  dashboardText,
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
  assert.ok(start.includes('دایرکت کانال'));
  assert.ok(!start.includes('پرسیدن سؤال'));
  const post = channelPostText({
    kind: 'build',
    text: 'ابزار تست شبکه ساختم',
    username: 'someone',
  });
  assert.ok(post.trimEnd().endsWith('#ساخته_من'));
  assert.ok(post.includes('@someone'));
  const archive = archiveOutcomeText(
    { kind: 'build', text: 'ابزار من', username: 'someone' },
    'published',
    { link: 'https://t.me/erffan_hub/123' },
  );
  assert.ok(archive.includes('t.me/erffan_hub/123'));
  assert.ok(archive.includes('#ساخته_من'));
  const preview = previewText({ text: 'ابزار من', username: 'someone' });
  assert.ok(preview.includes('پیش‌نمایش'));
  assert.ok(preview.trimEnd().endsWith('#ساخته_من'));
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

test('media detection: photo/document/video accepted, sticker/voice unsupported', () => {
  assert.deepEqual(mediaOf({ photo: [{ file_id: 'a', file_size: 1 }, { file_id: 'b', file_size: 9 }] }), {
    type: 'photo',
    file_id: 'b',
  });
  assert.deepEqual(mediaOf({ document: { file_id: 'd' } }), { type: 'document', file_id: 'd' });
  assert.deepEqual(mediaOf({ video: { file_id: 'v' } }), { type: 'video', file_id: 'v' });
  assert.equal(mediaOf({ text: 'سلام' }), null);
  assert.equal(unsupportedMediaKind({ sticker: {} }), 'sticker');
  assert.equal(unsupportedMediaKind({ voice: {} }), 'voice');
  assert.equal(unsupportedMediaKind({ text: 'سلام' }), null);
});

test('splitText: Telegram-sized chunks, nothing lost', () => {
  const body = Array.from({ length: 300 }, (_, i) => `خط شماره ${i} با متن کافی`).join('\n');
  const chunks = splitText(body, 4096);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((c) => c.length <= 4096));
  assert.equal(chunks.join('\n').replace(/\s+/g, ' '), body.replace(/\s+/g, ' '));
  assert.deepEqual(splitText('کوتاه', 4096), ['کوتاه']);
  assert.deepEqual(splitText('', 4096), []);
  const hard = splitText('x'.repeat(9000), 4096);
  assert.equal(hard.join('').length, 9000);
});

test('long submissions accepted up to a full Telegram message', () => {
  assert.equal(validateSubmission('build', 'الف '.repeat(1000)).ok, true);
  assert.equal(validateSubmission('build', 'x'.repeat(4097)).ok, false);
  // The question kind no longer exists.
  assert.equal(validateSubmission('question', 'متن به اندازه کافی بلند است').ok, false);
});

test('dashboard text: pending counts, today counts, toggles', () => {
  const text = dashboardText({
    pendingBuilds: 1,
    spamToday: 3,
    reportsToday: 1,
    settings: { cleaner: true, antispam: false },
  });
  assert.ok(!text.includes('سؤال در انتظار'));
  assert.ok(text.includes('ساخته در انتظار: 1'));
  assert.ok(text.includes('اسپم ۲۴ ساعت گذشته: 3'));
  assert.ok(text.includes('ضداسپم: خاموش'));
});

test('archive record preserves full text, author, date and link; withdrawn is one line', () => {
  const long = 'متن کامل ساخته ' + 'ب'.repeat(2000);
  const record = archiveOutcomeText(
    { kind: 'build', text: long, username: 'someone', created_at: Date.now(), media_type: 'photo' },
    'published',
    { link: 'https://t.me/erffan_hub/9' },
  );
  assert.ok(record.includes(long));
  assert.ok(record.includes('@someone'));
  assert.ok(record.includes('تاریخ ارسال'));
  assert.ok(record.includes('همراه: عکس'));
  assert.ok(record.includes('t.me/erffan_hub/9'));
  const line = withdrawnArchiveText({ id: 3, username: 'someone' });
  assert.ok(line.includes('پس گرفته شد'));
  assert.ok(!line.includes('\n'));
});

test('channel DM URL derives from channel URL with fallback; no questions archive section', () => {
  assert.equal(channelDmUrl(cfg), 'https://t.me/erffan_hub?direct');
  assert.equal(
    channelDmUrl({ channelUrl: 'https://t.me/other_channel/' }),
    'https://t.me/other_channel?direct',
  );
  assert.equal(channelDmUrl({}), 'https://t.me/erffan_hub?direct');
  assert.deepEqual(Object.keys(ARCHIVE_SECTIONS), ['builds', 'reports', 'stats']);
});

test('my builds text: statuses, published link, empty state', () => {
  assert.ok(myBuildsText([], cfg).includes('هنوز ساخته‌ای نفرستاده‌ای'));
  const text = myBuildsText(
    [
      { id: 2, status: 'published', text: 'دومی', channel_message_id: 55 },
      { id: 1, status: 'pending', text: 'اولی' },
    ],
    cfg,
  );
  assert.ok(text.includes('✅ منتشر شد'));
  assert.ok(text.includes('t.me/erffan_hub/55'));
  assert.ok(text.includes('⏳ در بررسی'));
});
