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
  const edited = [];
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
    async editMessageText(args) {
      edited.push({ method: 'editMessageText', ...args });
      const m = sent.find((x) => x.chat_id === args.chat_id && x.message_id === args.message_id);
      if (!m) throw new Error('message to edit not found');
      m.text = args.text;
      m.reply_markup = args.reply_markup;
      return true;
    },
    async editMessageCaption(args) {
      edited.push({ method: 'editMessageCaption', ...args });
      const m = sent.find((x) => x.chat_id === args.chat_id && x.message_id === args.message_id);
      if (!m) throw new Error('message to edit not found');
      m.caption = args.caption;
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
      const out = { pending: 0, published: 0, answered: 0, rejected: 0, closed: 0 };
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
  return { flow, sent, edited, deleted, answered, store, submissions, reports, events, users, to };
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
  assert.ok(cards[0].reply_markup.inline_keyboard.flat().some((b) => b.callback_data === `bpub:${sub.id}`));
  assert.equal(w.to(cfg.channelId).length, 0);
  assert.equal(w.to(cfg.archiveId).length, 0);

  await w.flow.handleCallback(callback(owner, cfg.controlId, `bpub:${sub.id}`, cards[0].message_id));

  assert.equal(sub.status, 'published');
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
  assertSeparateNotification(w, 'منتشر شد');

  // Deciding twice is refused.
  await w.flow.handleCallback(callback(owner, cfg.controlId, `bpub:${sub.id}`, cards[0].message_id));
  assert.equal(w.to(cfg.channelId).length, 1);
});

test('reject flow: archive line, member notified, nothing on channel', async () => {
  const w = makeWorld();
  const sub = await submitBuild(w);
  await w.flow.handleCallback(callback(owner, cfg.controlId, `brej:${sub.id}`));
  assert.equal(sub.status, 'rejected');
  assert.equal(w.to(cfg.channelId).length, 0);
  assert.ok(w.to(cfg.archiveId)[0].text.includes('رد شد'));
  assertSeparateNotification(w, 'منتشر نشد');
});

test('only the owner in the control group can decide', async () => {
  const w = makeWorld();
  const sub = await submitBuild(w);
  await w.flow.handleCallback(callback(member, cfg.controlId, `bpub:${sub.id}`));
  assert.equal(sub.status, 'pending');
  await w.flow.handleCallback(callback(owner, cfg.archiveId, `bpub:${sub.id}`));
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

// v3.1.1: notifications are separate standalone messages; the home
// screen is refreshed below them (old screen deleted, no duplicates).
function assertSeparateNotification(w, needle) {
  const msgs = w.to(member.id);
  const note = msgs.find((m) => m.text.includes(needle));
  assert.ok(note, `notification containing ${needle}`);
  assert.equal(note.reply_markup, undefined); // no menu buttons
  assert.ok(!w.edited.some((e) => e.message_id === note.message_id));
  const home = msgs[msgs.length - 1];
  assert.notEqual(home.message_id, note.message_id);
  assert.ok(home.reply_markup.inline_keyboard.flat().length > 0); // menu intact
  assert.ok(!home.text.includes(needle));
  assert.ok(w.deleted.some((d) => d.chat_id === member.id && d.message_id === msgs[0].message_id));
  return note;
}

async function submitQuestion(w, from = member, text = 'چطور روی اومارچی کیبورد فارسی را فعال کنم؟') {
  await w.flow.handleMessage(privateMsg(from, '/question'));
  await w.flow.handleMessage(privateMsg(from, text));
  return w.submissions[w.submissions.length - 1];
}

test('question flow: owner answers privately, Q&A archived, card deleted', async () => {
  const w = makeWorld();
  const sub = await submitQuestion(w);
  assert.equal(sub.kind, 'question');
  const card = w.to(cfg.controlId)[0];
  const buttons = card.reply_markup.inline_keyboard.flat().map((b) => b.callback_data);
  assert.deepEqual(buttons, [`qans:${sub.id}`, `qpub:${sub.id}`, `qclose:${sub.id}`]);

  await w.flow.handleCallback(callback(owner, cfg.controlId, `qans:${sub.id}`, card.message_id));
  // Card edited in place into waiting state — no new control message.
  assert.equal(w.to(cfg.controlId).length, 1);
  assert.ok(card.text.includes('جوابت را همین‌جا بنویس'));

  await w.flow.handleMessage(controlMsg(owner, 'در فایل input.lua مقدار kb_layout را us,ir بگذار.'));
  assert.equal(sub.status, 'answered');
  assert.ok(sub.answer_text.includes('kb_layout'));
  // Asker got the answer quoting the question, as a SEPARATE
  // message; the main screen was not overwritten by it.
  const note = assertSeparateNotification(w, 'جواب سؤالت رسید');
  assert.ok(note.text.includes('kb_layout'));
  // Archive has one compact Q&A record, no buttons; card deleted;
  // owner's answer message deleted from control.
  const records = w.to(cfg.archiveId);
  assert.equal(records.length, 1);
  assert.ok(records[0].text.includes('جواب داده شد'));
  assert.equal(records[0].reply_markup, undefined);
  assert.ok(w.deleted.some((d) => d.chat_id === cfg.controlId && d.message_id === card.message_id));
  assert.ok(w.deleted.some((d) => d.chat_id === cfg.controlId && d.message_id === 60));
});

test('question flow: publish to discussion group with #کمک, asker notified with link', async () => {
  const w = makeWorld();
  const sub = await submitQuestion(w);
  const card = w.to(cfg.controlId)[0];
  await w.flow.handleCallback(callback(owner, cfg.controlId, `qpub:${sub.id}`, card.message_id));
  assert.equal(sub.status, 'published');
  const posts = w.to(cfg.groupId);
  assert.equal(posts.length, 1);
  assert.ok(posts[0].text.includes('#کمک'));
  assert.ok(posts[0].text.includes('@sara'));
  assert.equal(w.to(cfg.channelId).length, 0); // questions never go to channel
  assertSeparateNotification(w, `t.me/erffanhub/${posts[0].message_id}`);
  assert.ok(w.to(cfg.archiveId)[0].text.includes('بحث و کمک منتشر شد'));
  assert.ok(w.deleted.some((d) => d.chat_id === cfg.controlId && d.message_id === card.message_id));
});

test('question flow: close notifies asker, archives one line, card deleted', async () => {
  const w = makeWorld();
  const sub = await submitQuestion(w);
  const card = w.to(cfg.controlId)[0];
  await w.flow.handleCallback(callback(owner, cfg.controlId, `qclose:${sub.id}`, card.message_id));
  assert.equal(sub.status, 'closed');
  assertSeparateNotification(w, 'بسته شد');
  assert.ok(w.to(cfg.archiveId)[0].text.includes('سؤال بسته شد'));
  assert.ok(w.deleted.some((d) => d.chat_id === cfg.controlId && d.message_id === card.message_id));
});

test('cancel answer restores the original card in place', async () => {
  const w = makeWorld();
  const sub = await submitQuestion(w);
  const card = w.to(cfg.controlId)[0];
  await w.flow.handleCallback(callback(owner, cfg.controlId, `qans:${sub.id}`, card.message_id));
  assert.ok(card.text.includes('جوابت را'));
  await w.flow.handleCallback(callback(owner, cfg.controlId, 'cancelreply', card.message_id));
  assert.equal(sub.status, 'pending');
  assert.ok(card.text.includes('سؤال جدید'));
  assert.equal(w.to(cfg.controlId).length, 1);
  // A later plain control message is NOT captured as an answer.
  await w.flow.handleMessage(controlMsg(owner, 'سلام'));
  assert.equal(sub.status, 'pending');
});

test('build flow: message maker, card returns to pending, then publish still works', async () => {
  const w = makeWorld();
  const sub = await submitBuild(w);
  const card = w.to(cfg.controlId)[0];
  const buttons = card.reply_markup.inline_keyboard.flat().map((b) => b.callback_data);
  assert.deepEqual(buttons, [`bpub:${sub.id}`, `bmsg:${sub.id}`, `brej:${sub.id}`]);
  await w.flow.handleCallback(callback(owner, cfg.controlId, `bmsg:${sub.id}`, card.message_id));
  await w.flow.handleMessage(controlMsg(owner, 'لینک دمو را هم اضافه کن تا منتشر کنم.'));
  assert.equal(sub.status, 'pending'); // not resolved by messaging
  assertSeparateNotification(w, 'پیام عرفان');
  assert.ok(card.text.includes('ساخته جدید')); // card restored
  await w.flow.handleCallback(callback(owner, cfg.controlId, `bpub:${sub.id}`, card.message_id));
  assert.equal(sub.status, 'published');
  assert.equal(w.to(cfg.channelId).length, 1);
});

test('single-screen private chat: navigation edits, never stacks', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(privateMsg(member, '/start'));
  const screenId = w.to(member.id)[0].message_id;
  await w.flow.handleCallback(callback(member, member.id, 'nav:rules', screenId));
  await w.flow.handleCallback(callback(member, member.id, 'nav:links', screenId));
  await w.flow.handleCallback(callback(member, member.id, 'sub:question', screenId));
  await w.flow.handleCallback(callback(member, member.id, 'nav:home', screenId));
  await w.flow.handleMessage(privateMsg(member, '/rules'));
  assert.equal(w.to(member.id).length, 1); // one message the whole time
  assert.ok(w.edited.length >= 4);
  assert.ok(w.to(member.id)[0].text.includes('قوانین'));
  // User command messages are deleted.
  assert.ok(w.deleted.filter((d) => d.chat_id === member.id).length >= 2);
});

test('regression: blocked question intake clears state instead of trapping the member', async () => {
  const w = makeWorld();
  await submitBuild(w); // one pending -> next submission is blocked
  await w.flow.handleMessage(privateMsg(member, '/question'));
  await w.flow.handleMessage(privateMsg(member, 'یک سؤال کامل و بلند درباره شروع کار دارم'));
  assert.equal(w.submissions.length, 1);
  assert.ok(w.to(member.id)[0].text.includes('صف بررسی'));
  // Intake state cleared: a plain message now shows home, not the
  // same failing submission again.
  await w.flow.handleMessage(privateMsg(member, 'سلام'));
  assert.ok(w.to(member.id)[0].text.includes('خوش اومدی'));
  assert.equal(await w.store.getSetting(`pending_submission:${member.id}`), null);
});

test('regression: too-short question keeps intake and succeeds on retry', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(privateMsg(member, '/question'));
  await w.flow.handleMessage(privateMsg(member, 'کمک'));
  assert.equal(w.submissions.length, 0);
  assert.ok(w.to(member.id)[0].text.includes('خیلی کوتاه'));
  await w.flow.handleMessage(privateMsg(member, 'چطور روی اومارچی کیبورد فارسی را فعال کنم؟'));
  assert.equal(w.submissions.length, 1);
  assert.equal(w.submissions[0].kind, 'question');
  assert.ok(w.to(member.id)[0].text.includes('سؤالت رسید'));
  assert.equal(w.to(member.id).length, 1); // still one screen
});

test('owner can test his own bot: rate limits never block the owner', async () => {
  const w = makeWorld();
  await submitQuestion(w, owner, 'سؤال آزمایشی اول برای تست ربات خودم');
  await submitQuestion(w, owner, 'سؤال آزمایشی دوم برای تست ربات خودم');
  assert.equal(w.submissions.length, 2);
});

test('control tools share one edited message; owner commands deleted', async () => {
  const w = makeWorld();
  await submitBuild(w);
  const cardsBefore = w.to(cfg.controlId).length;
  await w.flow.handleMessage(controlMsg(owner, '/pending'));
  await w.flow.handleMessage(controlMsg(owner, '/stats'));
  await w.flow.handleMessage(controlMsg(owner, '/settings'));
  // One card + one tool message, however many commands.
  assert.equal(w.to(cfg.controlId).length, cardsBefore + 1);
  assert.ok(w.deleted.filter((d) => d.chat_id === cfg.controlId && d.message_id === 60).length >= 3);
});

test('/pending resend replaces the card instead of duplicating it', async () => {
  const w = makeWorld();
  const sub = await submitBuild(w);
  const firstCard = w.to(cfg.controlId)[0];
  await w.flow.handleCallback(callback(owner, cfg.controlId, `resend:${sub.id}`));
  assert.ok(w.deleted.some((d) => d.chat_id === cfg.controlId && d.message_id === firstCard.message_id));
  assert.notEqual(sub.control_message_id, firstCard.message_id);
});
