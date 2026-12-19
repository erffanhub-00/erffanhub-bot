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

function makeWorld() {
  const sent = [];
  const deleted = [];
  const answered = [];
  let nextMessageId = 100;
  const api = {
    async sendMessage(args) {
      const message_id = nextMessageId++;
      sent.push({ method: 'sendMessage', message_id, ...args });
      return { message_id };
    },
    async sendPhoto(args) {
      const message_id = nextMessageId++;
      sent.push({ method: 'sendPhoto', message_id, ...args });
      return { message_id };
    },
    async deleteMessage(args) {
      deleted.push(args);
      return true;
    },
    async answerCallbackQuery(args) {
      answered.push(args);
      return true;
    },
    async getChatMembersCount({ chat_id }) {
      return chat_id === cfg.channelId ? 10 : 5;
    },
  };

  const settings = new Map();
  const users = new Map();
  const submissions = [];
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
    async trackUser(from) {
      const row = users.get(from.id) || {
        user_id: from.id,
        username: from.username || null,
        group_joined_at: null,
      };
      users.set(from.id, row);
      return row;
    },
    async markGroupJoined(from, now) {
      const row = users.get(from.id) || { user_id: from.id, username: from.username || null };
      if (!row.group_joined_at) row.group_joined_at = now;
      users.set(from.id, row);
    },
    async countUsers() {
      return users.size;
    },
    async insertSubmission(sub) {
      const row = { ...sub, id: nextId++ };
      submissions.push(row);
      return row;
    },
    async getSubmission(id) {
      return submissions.find((s) => s.id === Number(id)) || null;
    },
    async updateSubmission(id, patch) {
      Object.assign(submissions.find((s) => s.id === Number(id)), patch);
    },
    async listSubmissionsByUser(userId) {
      return submissions.filter((s) => s.user_id === Number(userId));
    },
    async listPendingSubmissions() {
      return submissions.filter((s) => s.status === 'pending');
    },
    async countSubmissionsByStatus() {
      const out = { pending: 0, approved: 0, rejected: 0 };
      for (const s of submissions) out[s.status] += 1;
      return out;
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
    async countReports() {
      return reports.length;
    },
    async insertEvent(event) {
      events.push(event);
    },
    async listEvents(kind) {
      return events.filter((e) => e.kind === kind);
    },
    async countEvents(kind) {
      return events.filter((e) => e.kind === kind).length;
    },
  };

  const flow = createFlow({ api, store, cfg });
  const to = (chatId) => sent.filter((m) => m.chat_id === chatId);
  return { flow, sent, deleted, answered, store, submissions, reports, events, users, to };
}

const privateMsg = (from, text, extra = {}) => ({
  message_id: 1,
  from,
  chat: { id: from.id, type: 'private' },
  text,
  ...extra,
});
const groupMsg = (from, text, extra = {}) => ({
  message_id: 50,
  from,
  chat: { id: cfg.groupId, type: 'supergroup' },
  text,
  ...extra,
});
const controlMsg = (from, text) => ({
  message_id: 60,
  from,
  chat: { id: cfg.controlId, type: 'supergroup' },
  text,
});
const callback = (from, chatId, data, messageId = 100) => ({
  id: 'cb1',
  from,
  data,
  message: { message_id: messageId, chat: { id: chatId, type: 'supergroup' } },
});

async function submitBuild(w) {
  await w.flow.handleMessage(privateMsg(member, '/build'));
  await w.flow.handleMessage(
    privateMsg(member, 'یک ابزار تست شبکه ساختم، لینکش در گیت‌هاب من است'),
  );
  return w.submissions[0];
}

test('submission flow: intake -> control card -> approve -> channel + archive, control cleared', async () => {
  const w = makeWorld();
  const sub = await submitBuild(w);
  assert.equal(sub.status, 'pending');
  const cards = w.to(cfg.controlId);
  assert.equal(cards.length, 1);
  assert.ok(cards[0].reply_markup.inline_keyboard[0][0].callback_data.startsWith('ok:'));
  assert.equal(w.to(cfg.channelId).length, 0);
  assert.equal(w.to(cfg.archiveId).length, 0);

  await w.flow.handleCallback(callback(owner, cfg.controlId, `ok:${sub.id}`, cards[0].message_id));

  assert.equal(sub.status, 'approved');
  const posts = w.to(cfg.channelId);
  assert.equal(posts.length, 1);
  assert.ok(posts[0].text.includes('#ساخته_من'));
  assert.ok(posts[0].text.includes('@sara'));
  const records = w.to(cfg.archiveId);
  assert.equal(records.length, 1);
  assert.ok(records[0].text.includes('منتشر شد'));
  assert.ok(records[0].text.includes(`t.me/erffan_hub/${posts[0].message_id}`));
  assert.equal(records[0].reply_markup, undefined); // archive: no buttons
  // Inbox-zero: control card deleted; member notified.
  assert.ok(w.deleted.some((d) => d.chat_id === cfg.controlId && d.message_id === cards[0].message_id));
  assert.ok(w.to(member.id).some((m) => m.text.includes('منتشر شد')));

  // Deciding twice is refused.
  await w.flow.handleCallback(callback(owner, cfg.controlId, `ok:${sub.id}`, cards[0].message_id));
  assert.equal(w.to(cfg.channelId).length, 1);
});

test('reject flow: archive line, member notified, nothing on channel', async () => {
  const w = makeWorld();
  const sub = await submitBuild(w);
  await w.flow.handleCallback(callback(owner, cfg.controlId, `no:${sub.id}`));
  assert.equal(sub.status, 'rejected');
  assert.equal(w.to(cfg.channelId).length, 0);
  assert.ok(w.to(cfg.archiveId)[0].text.includes('رد شد'));
  assert.ok(w.to(member.id).some((m) => m.text.includes('منتشر نشد')));
});

test('only the owner in the control group can decide', async () => {
  const w = makeWorld();
  const sub = await submitBuild(w);
  await w.flow.handleCallback(callback(member, cfg.controlId, `ok:${sub.id}`));
  assert.equal(sub.status, 'pending');
  await w.flow.handleCallback(callback(owner, cfg.archiveId, `ok:${sub.id}`));
  assert.equal(sub.status, 'pending');
  assert.equal(w.to(cfg.channelId).length, 0);
});

test('duplicate pending submission is blocked', async () => {
  const w = makeWorld();
  await submitBuild(w);
  await w.flow.handleMessage(privateMsg(member, '/question'));
  await w.flow.handleMessage(privateMsg(member, 'یک سؤال کامل و بلند درباره شروع کار دارم'));
  assert.equal(w.submissions.length, 1);
});

test('cleaner deletes join service messages and records the join time', async () => {
  const w = makeWorld();
  await w.flow.handleMessage({
    message_id: 70,
    from: member,
    chat: { id: cfg.groupId, type: 'supergroup' },
    new_chat_members: [member],
  });
  assert.ok(w.deleted.some((d) => d.chat_id === cfg.groupId && d.message_id === 70));
  assert.ok(w.users.get(member.id).group_joined_at > 0);
  assert.equal(w.to(cfg.controlId).length, 0);
  assert.equal(w.to(cfg.archiveId).length, 0);
});

test('anti-spam: new-member link deleted + archived, no control noise; repeat offender alerts control', async () => {
  const w = makeWorld();
  await w.flow.handleMessage({
    message_id: 70,
    from: member,
    chat: { id: cfg.groupId, type: 'supergroup' },
    new_chat_members: [member],
  });
  for (let i = 0; i < 3; i++) {
    await w.flow.handleMessage(groupMsg(member, `بیا اینجا t.me/spam${i}`, { message_id: 80 + i }));
  }
  assert.equal(w.deleted.filter((d) => d.chat_id === cfg.groupId).length, 4); // join + 3 spam
  assert.equal(w.to(cfg.archiveId).length, 3);
  assert.equal(w.events.filter((e) => e.kind === 'spam').length, 3);
  const alerts = w.to(cfg.controlId);
  assert.equal(alerts.length, 1);
  assert.ok(alerts[0].text.includes('اسپم تکراری'));
});

test('anti-spam leaves normal discussion and the owner alone', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(groupMsg(member, 'سلام، کسی با هایپرلند کار کرده؟'));
  await w.flow.handleMessage(groupMsg(owner, 'لینک کانال t.me/erffan_hub'));
  assert.equal(w.deleted.length, 0);
  assert.equal(w.events.length, 0);
});

test('/report creates a control card; owner deletes the reported message', async () => {
  const w = makeWorld();
  const spammer = { id: 9, first_name: 'Spam', username: 'spammer' };
  await w.flow.handleMessage(
    groupMsg(member, '/report', {
      message_id: 90,
      reply_to_message: { message_id: 89, from: spammer, text: 'تبلیغ نامناسب' },
    }),
  );
  assert.equal(w.reports.length, 1);
  const cards = w.to(cfg.controlId);
  assert.equal(cards.length, 1);
  assert.ok(cards[0].text.includes('گزارش عضو'));
  // The /report command itself is cleaned from the group.
  assert.ok(w.deleted.some((d) => d.message_id === 90));

  await w.flow.handleCallback(
    callback(owner, cfg.controlId, `repdel:${w.reports[0].id}`, cards[0].message_id),
  );
  assert.equal(w.reports[0].status, 'deleted');
  assert.ok(w.deleted.some((d) => d.chat_id === cfg.groupId && d.message_id === 89));
  assert.ok(w.to(cfg.archiveId)[0].text.includes('حذف شد'));
  assert.ok(w.deleted.some((d) => d.chat_id === cfg.controlId));
});

test('archive group: owner message becomes a tagged idea, original removed', async () => {
  const w = makeWorld();
  await w.flow.handleMessage({
    message_id: 95,
    from: owner,
    chat: { id: cfg.archiveId, type: 'supergroup' },
    text: 'ایده: چیت‌شیت گیت فارسی',
  });
  const records = w.to(cfg.archiveId);
  assert.equal(records.length, 1);
  assert.ok(records[0].text.includes('#ایده'));
  assert.ok(w.deleted.some((d) => d.chat_id === cfg.archiveId && d.message_id === 95));
  assert.equal(w.events.filter((e) => e.kind === 'idea').length, 1);
  // Non-owner in archive/control is ignored entirely.
  await w.flow.handleMessage({
    message_id: 96,
    from: member,
    chat: { id: cfg.archiveId, type: 'supergroup' },
    text: 'سلام',
  });
  await w.flow.handleMessage(controlMsg(member, '/stats'));
  assert.equal(w.to(cfg.archiveId).length, 1);
  assert.equal(w.to(cfg.controlId).length, 0);
});

test('owner tools live in control: settings toggle, stats, pending', async () => {
  const w = makeWorld();
  await submitBuild(w);
  await w.flow.handleMessage(controlMsg(owner, '/pending'));
  assert.ok(w.to(cfg.controlId).some((m) => m.text.includes('در صف بررسی')));
  await w.flow.handleMessage(controlMsg(owner, '/stats'));
  const stats = w.to(cfg.controlId).find((m) => m.text.includes('آمار کامیونیتی'));
  assert.ok(stats.text.includes('اعضای کانال: 10'));
  await w.flow.handleMessage(controlMsg(owner, '/settings'));
  await w.flow.handleCallback(callback(owner, cfg.controlId, 'set:cleaner'));
  assert.equal(await w.store.getSetting('cleaner'), '0');
  // Cleaner off: join message stays.
  const before = w.deleted.length;
  await w.flow.handleMessage({
    message_id: 71,
    from: member,
    chat: { id: cfg.groupId, type: 'supergroup' },
    new_chat_members: [{ id: 8, first_name: 'New' }],
  });
  assert.equal(w.deleted.length, before);
});

test('private menu shows the five shelves and buttons', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(privateMsg(member, '/start'));
  const home = w.to(member.id)[0];
  for (const tag of ['#یاد_بگیر', '#بساز', '#ابزار', '#کمک', '#ساخته_من']) {
    assert.ok(home.text.includes(tag));
  }
  const callbacks = home.reply_markup.inline_keyboard.flat().map((b) => b.callback_data);
  assert.deepEqual(callbacks, ['sub:build', 'sub:question', 'nav:rules', 'nav:links']);
});
