import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFlow } from '../tgcloud/lib/flow.js';
import { resolveConfig } from '../tgcloud/lib/pure.js';

const cfg = resolveConfig({
  OWNER_TELEGRAM_ID: 42,
  CHANNEL_ID: -1001,
  GROUP_ID: -1002,
  DB_GROUP_ID: -1003,
  RECEIPTS_GROUP_ID: -1004,
});
const owner = { id: 42, first_name: 'Erfan', username: 'erfan' };
const member = { id: 7, first_name: 'Sara', username: 'sara' };
const spammer = { id: 9, first_name: 'Spam', username: 'spammer' };

function makeWorld(memberships = {}) {
  const memberCalls = [];
  const pinned = [];
  const sent = [];
  const edited = [];
  const deleted = [];
  const answered = [];
  const banned = [];
  const unbanned = [];
  let nextMessageId = 100;
  const api = {
    async sendMessage(args) {
      const message_id = nextMessageId++;
      sent.push({ message_id, ...args });
      return { message_id };
    },
    async editMessageText(args) {
      edited.push(args);
      const m = sent.find((x) => x.chat_id === args.chat_id && x.message_id === args.message_id);
      if (!m) throw new Error('message to edit not found');
      m.text = args.text;
      m.reply_markup = args.reply_markup;
      return true;
    },
    async deleteMessage(args) {
      deleted.push(args);
      return true;
    },
    async answerCallbackQuery(args) {
      answered.push(args);
      return true;
    },
    async banChatMember(args) {
      banned.push(args);
      return true;
    },
    async unbanChatMember(args) {
      unbanned.push(args);
      return true;
    },
    async getChatMember(args) {
      memberCalls.push(args);
      const status = memberships[`${args.chat_id}:${args.user_id}`];
      if (status === 'error') throw new Error('api down');
      return { status: status || 'member' };
    },
    async pinChatMessage(args) {
      pinned.push(args);
      return true;
    },
  };

  const settings = new Map();
  const users = new Map();
  const reports = [];
  const events = [];
  let nextId = 1;
  const store = {
    async getSetting(k) {
      return settings.has(k) ? settings.get(k) : null;
    },
    async setSetting(k, v) {
      settings.set(k, v);
    },
    async deleteSetting(k) {
      settings.delete(k);
    },
    async getUser(id) {
      return users.get(Number(id)) || null;
    },
    async markGroupJoined(from, now) {
      const row = users.get(from.id) || { user_id: from.id, username: from.username || null };
      if (!row.group_joined_at) row.group_joined_at = now;
      users.set(from.id, row);
    },
    async insertReport(report) {
      const row = { ...report, id: nextId++ };
      reports.push(row);
      return row;
    },
    async getReport(id) {
      return reports.find((r) => r.id === Number(id)) || null;
    },
    async updateReport(id, patch) {
      Object.assign(reports.find((r) => r.id === Number(id)), patch);
    },
    async findPendingReport(chatId, messageId) {
      return (
        reports.find(
          (r) =>
            r.status === 'pending' &&
            Number(r.chat_id) === Number(chatId) &&
            Number(r.message_id) === Number(messageId),
        ) || null
      );
    },
    async insertEvent(event) {
      events.push(event);
    },
    async listEvents(kind) {
      return kind ? events.filter((e) => e.kind === kind) : events;
    },
  };

  const flow = createFlow({ api, store, cfg });
  return { flow, sent, edited, deleted, answered, banned, unbanned, settings, users, reports, events, memberCalls, pinned };
}

const priv = (from, text, message_id = 1) => ({
  message_id,
  chat: { id: from.id, type: 'private' },
  from,
  text,
});
const groupMsg = (from, text, message_id = 1, extra = {}) => ({
  message_id,
  chat: { id: cfg.groupId, type: 'supergroup' },
  from,
  text,
  ...extra,
});

test('private /start: one welcome with DM button, never stacks', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(priv(member, '/start', 1));
  await w.flow.handleMessage(priv(member, 'سلام، یه سؤال دارم', 2));
  await w.flow.handleMessage(priv(member, '/help', 3));
  // Exactly one bot message; later ones edit it in place.
  assert.equal(w.sent.length, 1);
  assert.equal(w.edited.length, 2);
  assert.match(w.sent[0].text, /دایرکت کانال/);
  const buttons = w.sent[0].reply_markup.inline_keyboard.flat();
  assert.equal(buttons[0].url, 'https://t.me/erffan_hub?direct');
  assert.ok(buttons.every((b) => b.url));
  // User messages deleted where possible.
  assert.deepEqual(
    w.deleted.map((d) => d.message_id),
    [1, 2, 3],
  );
});

test('private build/photo gets the same pointer, no intake', async () => {
  const w = makeWorld();
  await w.flow.handleMessage({
    message_id: 5,
    chat: { id: member.id, type: 'private' },
    from: member,
    photo: [{ file_id: 'p1', file_size: 10 }],
    caption: 'ساخته‌م اینه',
  });
  assert.equal(w.sent.length, 1);
  assert.match(w.sent[0].text, /ساخته‌ات را از دایرکت کانال بفرست/);
  assert.equal(w.reports.length, 0);
  assert.equal(w.events.length, 0);
});

test('owner /status and toggles edit the same pointer message', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(priv(owner, '/status', 1));
  assert.equal(w.sent.length, 1);
  assert.match(w.sent[0].text, /وضعیت ربات/);
  assert.match(w.sent[0].text, /تمیزکننده.*روشن/);

  await w.flow.handleMessage(priv(owner, '/cleaner off', 2));
  assert.equal(w.sent.length, 1);
  assert.match(w.sent[0].text, /تمیزکننده.*خاموش/);
  assert.equal(w.settings.get('cleaner'), '0');

  await w.flow.handleMessage(priv(owner, '/antispam off', 3));
  assert.match(w.sent[0].text, /ضداسپم.*خاموش/);

  // Non-owner toggle attempt just gets the welcome pointer.
  await w.flow.handleMessage(priv(member, '/cleaner on', 4));
  assert.equal(w.settings.get('cleaner'), '0');
});

test('group cleaner deletes service messages, marks join time', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(
    groupMsg(member, '', 10, { new_chat_members: [{ id: 7, username: 'sara' }] }),
  );
  assert.deepEqual(w.deleted, [{ chat_id: cfg.groupId, message_id: 10 }]);
  assert.ok(w.users.get(7).group_joined_at);

  await w.flow.handleMessage(groupMsg(member, '', 11, { left_chat_member: { id: 8 } }));
  assert.equal(w.deleted.length, 2);

  // Cleaner off: service messages stay.
  w.settings.set('cleaner', '0');
  await w.flow.handleMessage(groupMsg(member, '', 12, { pinned_message: {} }));
  assert.equal(w.deleted.length, 2);
});

test('anti-spam silently deletes, repeat offender auto-banned + owner alert', async () => {
  const w = makeWorld();
  for (let i = 0; i < 3; i++) {
    await w.flow.handleMessage(groupMsg(spammer, `best casino ${i}`, 20 + i));
  }
  assert.deepEqual(
    w.deleted.map((d) => d.message_id),
    [20, 21, 22],
  );
  assert.equal(w.events.filter((e) => e.kind === 'spam').length, 3);
  // No alert per deletion; one alert after the auto-ban.
  assert.deepEqual(w.banned, [{ chat_id: cfg.groupId, user_id: 9 }]);
  assert.equal(w.sent.length, 1);
  assert.equal(w.sent[0].chat_id, cfg.ownerId);
  assert.match(w.sent[0].text, /خودکار بن شد/);

  // Owner undoes the ban; alert message deleted.
  await w.flow.handleCallback({
    id: 'q1',
    from: owner,
    data: 'ban:undo:9',
    message: { message_id: w.sent[0].message_id, chat: { id: cfg.ownerId, type: 'private' } },
  });
  assert.deepEqual(w.unbanned, [{ chat_id: cfg.groupId, user_id: 9, only_if_banned: true }]);
  assert.ok(w.deleted.some((d) => d.message_id === w.sent[0].message_id));
});

test('normal group discussion untouched, owner exempt', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(groupMsg(member, 'سلام، این ابزار رو دیدین؟ https://example.com', 30));
  await w.flow.handleMessage(groupMsg(owner, 'casino', 31));
  assert.equal(w.deleted.length, 0);
  assert.equal(w.sent.length, 0);
});

test('/report alerts owner DM only, deduped, delete+ban action works', async () => {
  const w = makeWorld();
  const reportMsg = groupMsg(member, '/report', 40, {
    reply_to_message: { message_id: 39, from: spammer, text: 'buy followers' },
  });
  await w.flow.handleMessage(reportMsg);
  await w.flow.handleMessage({ ...reportMsg, message_id: 41 });

  // One alert, in the owner's private chat — no control group.
  assert.equal(w.sent.length, 1);
  assert.equal(w.sent[0].chat_id, cfg.ownerId);
  assert.match(w.sent[0].text, /گزارش از @sara درباره @spammer/);
  assert.match(w.sent[0].text, /buy followers/);
  assert.equal(w.reports.length, 1);
  // The /report commands themselves are cleaned from the group.
  assert.deepEqual(
    w.deleted.map((d) => d.message_id),
    [40, 41],
  );

  const reportId = w.reports[0].id;
  await w.flow.handleCallback({
    id: 'q2',
    from: owner,
    data: `rep:del:${reportId}`,
    message: { message_id: w.sent[0].message_id, chat: { id: cfg.ownerId, type: 'private' } },
  });
  assert.equal(w.reports[0].status, 'deleted');
  assert.deepEqual(w.banned, [{ chat_id: cfg.groupId, user_id: 9 }]);
  assert.ok(w.deleted.some((d) => d.chat_id === cfg.groupId && d.message_id === 39));
  assert.ok(w.deleted.some((d) => d.chat_id === cfg.ownerId));
});

test('/report dismiss keeps message, alert deleted', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(
    groupMsg(member, '/report', 50, {
      reply_to_message: { message_id: 49, from: spammer, text: 'hi' },
    }),
  );
  await w.flow.handleCallback({
    id: 'q3',
    from: owner,
    data: `rep:ok:${w.reports[0].id}`,
    message: { message_id: w.sent[0].message_id, chat: { id: cfg.ownerId, type: 'private' } },
  });
  assert.equal(w.reports[0].status, 'dismissed');
  assert.equal(w.banned.length, 0);
  assert.ok(!w.deleted.some((d) => d.message_id === 49));
});

test('legacy buttons anywhere: message deleted + toast', async () => {
  const w = makeWorld();
  for (const [i, data] of ['bpub:3', 'dash:home', 'preview:send', 'qans:2', 'ok:5', 'nav:home'].entries()) {
    await w.flow.handleCallback({
      id: `q${i}`,
      from: owner,
      data,
      message: { message_id: 60 + i, chat: { id: -1003, type: 'supergroup' } },
    });
  }
  assert.deepEqual(
    w.deleted.map((d) => d.message_id),
    [60, 61, 62, 63, 64, 65],
  );
  assert.ok(w.answered.every((a) => a.text === 'این بخش حذف شده'));
});

test('old control/archive groups and channel are ignored', async () => {
  const w = makeWorld();
  await w.flow.handleMessage({
    message_id: 70,
    chat: { id: -1003, type: 'supergroup' },
    from: owner,
    text: '/pending',
  });
  await w.flow.handleMessage({
    message_id: 71,
    chat: { id: -1004, type: 'supergroup' },
    from: owner,
    text: 'ایده',
  });
  await w.flow.handleMessage({
    message_id: 72,
    chat: { id: cfg.channelId, type: 'channel' },
    text: 'پست کانال',
  });
  assert.equal(w.sent.length, 0);
  assert.equal(w.deleted.length, 0);
});

test('zero config does not crash', async () => {
  const w = makeWorld();
  const flow = createFlow({
    api: {
      async sendMessage(args) {
        return { message_id: 1, ...args };
      },
      async deleteMessage() {
        return true;
      },
      async answerCallbackQuery() {
        return true;
      },
    },
    store: {
      async getSetting() {
        return null;
      },
      async setSetting() {},
      async getUser() {
        return null;
      },
      async markGroupJoined() {},
      async findPendingReport() {
        return null;
      },
      async insertReport() {
        return null;
      },
      async insertEvent() {},
      async listEvents() {
        return [];
      },
    },
    cfg: resolveConfig({}),
  });
  await flow.handleMessage(priv(member, '/start', 1));
  await flow.handleMessage(groupMsg(spammer, 'casino', 2));
  await flow.handleCallback({
    id: 'q',
    from: member,
    data: 'bpub:1',
    message: { message_id: 3, chat: { id: 7, type: 'private' } },
  });
  assert.ok(w); // reached here without throwing
});

test('force-join: non-channel-member deleted + one notice, unlocks after joining', async () => {
  const outsider = { id: 11, first_name: 'Out', username: 'outsider' };
  const memberships = { [`${cfg.channelId}:11`]: 'left' };
  const w = makeWorld(memberships);
  await w.flow.handleMessage(groupMsg(outsider, 'سلام', 80));
  await w.flow.handleMessage(groupMsg(outsider, 'باز سلام', 81));
  // Both messages deleted, exactly ONE notice (no spam).
  assert.deepEqual(w.deleted.map((d) => d.message_id), [80, 81]);
  assert.equal(w.sent.length, 1);
  assert.match(w.sent[0].text, /@outsider.*عضو کانال شو/);
  assert.equal(w.sent[0].reply_markup.inline_keyboard[0][0].url, cfg.channelUrl);

  // Joins the channel → next message passes, notice auto-deleted.
  memberships[`${cfg.channelId}:11`] = 'member';
  await w.flow.handleMessage(groupMsg(outsider, 'حالا عضوم', 82));
  assert.ok(w.deleted.some((d) => d.message_id === w.sent[0].message_id));
  assert.ok(!w.deleted.some((d) => d.message_id === 82));

  // Positive result cached: no new API call for the next message.
  const calls = w.memberCalls.length;
  await w.flow.handleMessage(groupMsg(outsider, 'پیام بعدی', 83));
  assert.equal(w.memberCalls.length, calls);
});

test('force-join: group admin exempt, toggle off disables, fail-open on API error', async () => {
  const admin = { id: 12, first_name: 'Admin', username: 'admin' };
  const w = makeWorld({
    [`${cfg.channelId}:12`]: 'left',
    [`${cfg.groupId}:12`]: 'administrator',
  });
  await w.flow.handleMessage(groupMsg(admin, 'سلام', 84));
  assert.equal(w.deleted.length, 0);
  assert.equal(w.sent.length, 0);

  const outsider = { id: 13, first_name: 'Out', username: 'out13' };
  const w2 = makeWorld({ [`${cfg.channelId}:13`]: 'left' });
  w2.settings.set('forcejoin', '0');
  await w2.flow.handleMessage(groupMsg(outsider, 'سلام', 85));
  assert.equal(w2.deleted.length, 0);

  const w3 = makeWorld({ [`${cfg.channelId}:13`]: 'error' });
  await w3.flow.handleMessage(groupMsg(outsider, 'سلام', 86));
  assert.equal(w3.deleted.length, 0); // fail-open
  assert.ok(w3.events.some((e) => e.kind === 'forcejoin_error'));
});

test('/start join gate + ✅ recheck edits to normal welcome', async () => {
  const memberships = {
    [`${cfg.channelId}:7`]: 'left',
    [`${cfg.groupId}:7`]: 'member',
  };
  const w = makeWorld(memberships);
  await w.flow.handleMessage(priv(member, '/start', 1));
  assert.equal(w.sent.length, 1);
  assert.match(w.sent[0].text, /عضویت در کانال.*اجباری/);
  const buttons = w.sent[0].reply_markup.inline_keyboard.flat();
  assert.ok(buttons.some((b) => b.text.includes('عضویت در کانال')));
  assert.ok(buttons.some((b) => b.callback_data === 'join:check'));

  // ✅ before joining: told what is missing, gate stays.
  await w.flow.handleCallback({
    id: 'j1', from: member, data: 'join:check',
    message: { message_id: w.sent[0].message_id, chat: { id: member.id, type: 'private' } },
  });
  assert.match(w.answered.at(-1).text, /هنوز عضو کانال نیستی/);
  assert.match(w.sent[0].text, /اجباری/);

  // Joins, taps ✅: same message becomes the normal welcome.
  memberships[`${cfg.channelId}:7`] = 'member';
  await w.flow.handleCallback({
    id: 'j2', from: member, data: 'join:check',
    message: { message_id: w.sent[0].message_id, chat: { id: member.id, type: 'private' } },
  });
  assert.match(w.answered.at(-1).text, /تأیید شد/);
  assert.match(w.sent[0].text, /دایرکت کانال بفرست/);
  assert.equal(w.sent.length, 1);
});

test('group welcome: one alive, previous deleted; toggle off', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(
    groupMsg(member, '', 90, { new_chat_members: [{ id: 21, username: 'new1' }] }),
  );
  await w.flow.handleMessage(
    groupMsg(member, '', 91, { new_chat_members: [{ id: 22, username: 'new2' }] }),
  );
  assert.equal(w.sent.length, 2);
  assert.match(w.sent[0].text, /@new1 خوش اومدی/);
  assert.match(w.sent[1].text, /@new2 خوش اومدی/);
  // Service messages + first welcome deleted; only latest alive.
  assert.deepEqual(w.deleted.map((d) => d.message_id), [90, 91, w.sent[0].message_id]);
  const btns = w.sent[1].reply_markup.inline_keyboard.flat();
  assert.equal(btns[0].url, 'https://t.me/erffan_hub?direct');

  w.settings.set('welcome', '0');
  await w.flow.handleMessage(
    groupMsg(member, '', 92, { new_chat_members: [{ id: 23, username: 'new3' }] }),
  );
  assert.equal(w.sent.length, 2);
});

test('/pinwelcome does not exist: no channel post, no pin', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(priv(owner, '/pinwelcome', 1));
  assert.equal(w.pinned.length, 0);
  assert.ok(!w.sent.some((m) => m.chat_id === cfg.channelId));
});

test('owner toggles forcejoin/welcome, status shows them', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(priv(owner, '/forcejoin off', 1));
  assert.equal(w.settings.get('forcejoin'), '0');
  assert.match(w.sent[0].text, /عضویت اجباری کانال: خاموش/);
  await w.flow.handleMessage(priv(owner, '/welcome off', 2));
  assert.equal(w.settings.get('welcome'), '0');
  assert.match(w.sent[0].text, /خوشامد گروه: خاموش/);
});
