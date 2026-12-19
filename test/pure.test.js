import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  channelDmUrl,
  containsLink,
  groupMessageLink,
  isServiceMessage,
  parseBannedWords,
  parseCommand,
  parseSettings,
  reportAlertText,
  resolveConfig,
  roleForChat,
  spamVerdict,
  statusText,
  welcomeText,
} from '../tgcloud/lib/pure.js';
import { welcomeKeyboard } from '../tgcloud/lib/keyboards.js';

const cfg = resolveConfig({
  OWNER_TELEGRAM_ID: 42,
  CHANNEL_ID: -1001,
  GROUP_ID: -1002,
  DB_GROUP_ID: -1003,
  RECEIPTS_GROUP_ID: -1004,
});

test('resolveConfig ignores legacy control/archive ids, zero-safe', () => {
  assert.equal(cfg.ownerId, 42);
  assert.equal(cfg.groupId, -1002);
  assert.equal('controlId' in cfg, false);
  assert.equal('archiveId' in cfg, false);
  const empty = resolveConfig({});
  assert.equal(empty.ownerId, 0);
  assert.equal(empty.groupId, 0);
  assert.equal(empty.channelUrl, 'https://t.me/erffan_hub');
  assert.equal(resolveConfig({ SITE_URL: '' }).siteUrl, '');
});

test('channel DM url derived from channel url', () => {
  assert.equal(channelDmUrl(cfg), 'https://t.me/erffan_hub?direct');
  assert.equal(
    channelDmUrl({ channelUrl: 'https://t.me/other/' }),
    'https://t.me/other?direct',
  );
  assert.equal(
    channelDmUrl({ channelUrl: 'https://t.me/other?direct' }),
    'https://t.me/other?direct',
  );
});

test('roles: group/channel/private only, old control/archive are other', () => {
  assert.equal(roleForChat(-1002, 'supergroup', cfg), 'group');
  assert.equal(roleForChat(-1001, 'channel', cfg), 'channel');
  assert.equal(roleForChat(7, 'private', cfg), 'private');
  assert.equal(roleForChat(-1003, 'supergroup', cfg), 'other');
  assert.equal(roleForChat(-1004, 'supergroup', cfg), 'other');
});

test('welcome points to channel DM and buttons are URL-only', () => {
  assert.match(welcomeText(), /دایرکت کانال/);
  const kb = welcomeKeyboard(cfg);
  const flat = kb.inline_keyboard.flat();
  assert.deepEqual(
    flat.map((b) => b.text),
    ['💬 پیام به عرفان', '📣 کانال Erffan Hub', '👥 بحث و کمک', '🌐 سایت'],
  );
  assert.equal(flat[0].url, 'https://t.me/erffan_hub?direct');
  assert.ok(flat.every((b) => b.url && !b.callback_data));
  const noSite = welcomeKeyboard(resolveConfig({ SITE_URL: '' }));
  assert.equal(noSite.inline_keyboard.flat().length, 3);
});

test('service messages detected, normal messages not', () => {
  assert.equal(isServiceMessage({ new_chat_members: [{ id: 1 }] }), true);
  assert.equal(isServiceMessage({ left_chat_member: { id: 1 } }), true);
  assert.equal(isServiceMessage({ pinned_message: {} }), true);
  assert.equal(isServiceMessage({ text: 'سلام' }), false);
  assert.equal(isServiceMessage(null), false);
});

test('anti-spam: banned word, new-member link, flood, repeat', () => {
  const now = Date.now();
  const base = { now, bannedWords: ['casino'], recent: { times: [], hashes: [] } };
  assert.equal(spamVerdict({ ...base, text: 'best casino ever' }).reason, 'banned');
  assert.equal(
    spamVerdict({ ...base, text: 'see https://x.example', joinedAt: now - 1000 }).reason,
    'new-member-link',
  );
  // Established member with a link: fine. Unknown join time: fine.
  assert.equal(
    spamVerdict({ ...base, text: 'see https://x.example', joinedAt: now - 48 * 3600e3 }).spam,
    false,
  );
  assert.equal(spamVerdict({ ...base, text: 'see https://x.example', joinedAt: null }).spam, false);
  assert.equal(
    spamVerdict({
      ...base,
      text: 'hi',
      recent: { times: [now - 1, now - 2, now - 3, now - 4, now - 5], hashes: [] },
    }).reason,
    'flood',
  );
  assert.equal(spamVerdict({ ...base, text: 'سلام بچه‌ها، این ابزار خوبه' }).spam, false);
  assert.equal(containsLink('t.me/spam'), true);
  assert.equal(containsLink('متن معمولی'), false);
});

test('report alert and status texts', () => {
  const text = reportAlertText(
    {
      reporter_username: 'sara',
      target_username: 'spammer',
      text: 'buy now',
      message_id: 55,
    },
    cfg,
  );
  assert.match(text, /@sara/);
  assert.match(text, /@spammer/);
  assert.match(text, /t\.me\/erffanhub\/55/);
  assert.equal(groupMessageLink(cfg, 55), 'https://t.me/erffanhub/55');
  const status = statusText(cfg, { cleaner: true, antispam: false });
  assert.match(status, /تمیزکننده.*روشن/);
  assert.match(status, /ضداسپم.*خاموش/);
  assert.match(status, /\/cleaner on\|off/);
});

test('settings and banned words parse with safe defaults', () => {
  assert.deepEqual(parseSettings({}), { cleaner: true, antispam: true, forcejoin: true, welcome: true });
  assert.deepEqual(parseSettings({ cleaner: '0', antispam: '1', forcejoin: '0' }), {
    cleaner: false,
    antispam: true,
    forcejoin: false,
    welcome: true,
  });
  assert.ok(parseBannedWords(null).includes('casino'));
  assert.deepEqual(parseBannedWords('["x","y"]'), ['x', 'y']);
  assert.deepEqual(parseCommand('/cleaner@erffanhubbot off'), {
    command: '/cleaner',
    args: ['off'],
  });
  assert.equal(parseCommand('سلام'), null);
});
