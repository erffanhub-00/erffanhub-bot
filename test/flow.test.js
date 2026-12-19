import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFlow } from '../tgcloud/lib/flow.js';
import { resolveConfig } from '../tgcloud/lib/pure.js';
import { MENU_BUTTONS } from '../tgcloud/lib/keyboards.js';

const cfg = resolveConfig({
  OWNER_TELEGRAM_ID: 42,
  CHANNEL_ID: -1001,
  GROUP_ID: -1002,
  DB_GROUP_ID: -1003,
  RECEIPTS_GROUP_ID: -1004,
});
const owner = { id: 42, first_name: 'Erfan', username: 'erfan' };
const member = { id: 7, first_name: 'Sara', username: 'sara' };

function makeWorld({ forum = true } = {}) {
  const sent = [];
  const edited = [];
  const deleted = [];
  const answered = [];
  const banned = [];
  const topics = [];
  let nextMessageId = 100;
  let nextThreadId = 500;
  const sender = (method) => async (args) => {
    const message_id = nextMessageId++;
    sent.push({ method, message_id, ...args });
    return { message_id };
  };
  const api = {
    sendMessage: sender('sendMessage'),
    sendPhoto: sender('sendPhoto'),
    sendDocument: sender('sendDocument'),
    sendVideo: sender('sendVideo'),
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
    async createForumTopic(args) {
      if (!forum) throw new Error('not a forum');
      const message_thread_id = nextThreadId++;
      topics.push({ ...args, message_thread_id });
      return { message_thread_id, name: args.name };
    },
    async banChatMember(args) {
      banned.push(args);
      return true;
    },
    async pinChatMessage() {
      return true;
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
      const out = { pending: 0, published: 0, rejected: 0, withdrawn: 0 };
      for (const s of submissions) {
        if (s.kind === 'build' && out[s.status] !== undefined) out[s.status] += 1;
      }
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
    async listReports() {
      return reports;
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
  return { flow, sent, edited, deleted, answered, banned, topics, store, submissions, reports, events, users, to };
}

const privateMsg = (from, text, extra = {}) => ({
  message_id: 1,
  from,
  chat: { id: from.id, type: 'private' },
  text,
  ...extra,
});
const privateMedia = (from, kind, caption, fileId = 'file1') => ({
  message_id: 2,
  from,
  chat: { id: from.id, type: 'private' },
  caption,
  ...(kind === 'photo'
    ? { photo: [{ file_id: fileId, file_size: 10 }] }
    : { [kind]: { file_id: fileId } }),
});
const groupMsg = (from, text, extra = {}) => ({
  message_id: 50,
  from,
  chat: { id: cfg.groupId, type: 'supergroup' },
  text,
  ...extra,
});
const controlMsg = (from, text, extra = {}) => ({
  message_id: 60,
  from,
  chat: { id: cfg.controlId, type: 'supergroup' },
  text,
  ...extra,
});
const callback = (from, chatId, data, messageId = 100) => ({
  id: 'cb1',
  from,
  data,
  message: {
    message_id: messageId,
    chat: { id: chatId, type: chatId > 0 ? 'private' : 'supergroup' },
  },
});

const buttonsOf = (m) => (m?.reply_markup?.inline_keyboard || []).flat().map((b) => b.callback_data);
const cardOf = (w, sub) =>
  w.to(cfg.controlId).find((m) => buttonsOf(m).some((d) => d.endsWith(`:${sub.id}`)));
// Dashboard is always created before any card/alert, so it is the
// first control message; its text changes with the current view.
const dashboardOf = (w) => w.to(cfg.controlId)[0];
const welcomeCount = (w, userId = member.id) =>
  w.to(userId).filter((m) => (m.text || '').includes('خوش اومدی')).length;

// v3.3.0: notifications are separate standalone messages with
// only ✖️ بستن, and NOTHING (welcome/menu) is resent after them.
function assertSeparateNotification(w, needle, userId = member.id) {
  const msgs = w.to(userId);
  const note = msgs.find((m) => (m.text || m.caption || '').includes(needle));
  assert.ok(note, `notification containing ${needle}`);
  assert.deepEqual(buttonsOf(note), ['close:msg']);
  assert.ok(!w.edited.some((e) => e.message_id === note.message_id));
  const after = msgs.slice(msgs.indexOf(note) + 1);
  assert.ok(!after.some((m) => (m.text || '').includes('خوش اومدی')), 'no welcome resend');
  return note;
}

// Collect -> preview (nothing saved, nothing in control yet).
async function toPreview(w, from = member, text = 'یک ابزار تست شبکه ساختم، لینکش در گیت‌هاب من است') {
  await w.flow.handleMessage(privateMsg(from, '/build'));
  await w.flow.handleMessage(privateMsg(from, text));
  return w.to(from.id).at(-1);
}

async function confirmPreview(w, from = member) {
  const preview = w.to(from.id).at(-1);
  await w.flow.handleCallback(callback(from, from.id, 'preview:send', preview.message_id));
  return w.submissions[w.submissions.length - 1];
}

async function submitBuild(w, from = member, text) {
  await toPreview(w, from, text);
  return confirmPreview(w, from);
}

test('/start: ONE short welcome, persistent build-only keyboard, no question entry', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(privateMsg(member, '/start'));
  const msgs = w.to(member.id);
  assert.equal(msgs.length, 1);
  const welcome = msgs[0];
  assert.ok(welcome.text.includes('دایرکت کانال'));
  assert.ok(!welcome.text.includes('پرسیدن سؤال'));
  const kb = welcome.reply_markup;
  assert.equal(kb.resize_keyboard, true);
  assert.equal(kb.is_persistent, true);
  assert.deepEqual(
    kb.keyboard.flat().map((b) => b.text),
    [MENU_BUTTONS.build, MENU_BUTTONS.mine, MENU_BUTTONS.dm, MENU_BUTTONS.rules, MENU_BUTTONS.links],
  );
  assert.ok(!JSON.stringify(kb).includes('سؤال'));
});

test('taps: DM section with channel-direct URL, mine empty state, one section only', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(privateMsg(member, '/start'));
  await w.flow.handleMessage(privateMsg(member, MENU_BUTTONS.dm, { message_id: 11 }));
  assert.ok(w.deleted.some((d) => d.chat_id === member.id && d.message_id === 11));
  const section = w.to(member.id)[1];
  assert.ok(section.text.includes('دایرکت کانال'));
  const urlBtn = section.reply_markup.inline_keyboard.flat().find((b) => b.url);
  assert.equal(urlBtn.url, 'https://t.me/erffan_hub?direct');

  await w.flow.handleMessage(privateMsg(member, MENU_BUTTONS.mine, { message_id: 12 }));
  assert.equal(w.to(member.id).length, 2); // same section edited
  assert.ok(section.text.includes('هنوز ساخته‌ای نفرستاده‌ای'));

  // Legacy /question entry redirects to DM, opens no intake.
  await w.flow.handleMessage(privateMsg(member, '/question'));
  assert.ok(section.text.includes('دایرکت کانال'));
  assert.equal(await w.store.getSetting(`pending_submission:${member.id}`), null);
  assert.equal(w.submissions.length, 0);
  assert.equal(welcomeCount(w), 1);
});

test('build flow: prompt with example -> preview gate -> transient confirmation dies on next interaction', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(privateMsg(member, '/start'));
  const welcome = w.to(member.id)[0];
  await w.flow.handleMessage(privateMsg(member, MENU_BUTTONS.build, { message_id: 11 }));
  const section = w.to(member.id)[1];
  assert.ok(section.text.includes('مثال:'));
  assert.deepEqual(buttonsOf(section), ['sub:cancel']);

  await w.flow.handleMessage(privateMsg(member, 'ابزار تست شبکه، پینگ را نشان می‌دهد، github.com/sara/net'));
  // Preview: exactly the channel post, nothing saved or in control.
  assert.ok(section.text.includes('پیش‌نمایش'));
  assert.ok(section.text.includes('🚀 ساخته یکی از اعضا'));
  assert.ok(section.text.trimEnd().endsWith('#ساخته_من'));
  assert.deepEqual(buttonsOf(section), ['preview:send', 'preview:restart', 'preview:cancel']);
  assert.equal(w.submissions.length, 0);
  assert.equal(w.to(cfg.controlId).length, 0);

  await w.flow.handleCallback(callback(member, member.id, 'preview:send', section.message_id));
  assert.equal(w.submissions.length, 1);
  assert.ok(cardOf(w, w.submissions[0]));
  // Preview message became the transient confirmation with ✖️.
  assert.ok(section.text.includes('ساخته‌ت رسید'));
  assert.deepEqual(buttonsOf(section), ['close:msg']);
  assert.equal(welcomeCount(w), 1);
  assert.ok(welcome.text.includes('خوش اومدی'));

  // Next interaction deletes the confirmation, shows one section.
  await w.flow.handleMessage(privateMsg(member, MENU_BUTTONS.rules, { message_id: 13 }));
  assert.ok(w.deleted.some((d) => d.chat_id === member.id && d.message_id === section.message_id));
  const rules = w.to(member.id).at(-1);
  assert.ok(rules.text.includes('قوانین'));
  assert.equal(welcomeCount(w), 1);
});

test('preview cancel and restart: nothing reaches control', async () => {
  const w = makeWorld();
  const preview = await toPreview(w);
  await w.flow.handleCallback(callback(member, member.id, 'preview:restart', preview.message_id));
  assert.ok(preview.text.includes('ساخته‌ت را بفرست'));
  await w.flow.handleMessage(privateMsg(member, 'نسخه دوم ساخته من با توضیح کامل و لینک گیت‌هاب'));
  assert.ok(preview.text.includes('نسخه دوم'));
  await w.flow.handleCallback(callback(member, member.id, 'preview:cancel', preview.message_id));
  assert.ok(preview.text.includes('منوی اصلی'));
  assert.equal(w.submissions.length, 0);
  assert.equal(w.to(cfg.controlId).length, 0);
  assert.equal(await w.store.getSetting(`pending_submission:${member.id}`), null);
});

test('transient confirmation: ✖️ بستن deletes it immediately', async () => {
  const w = makeWorld();
  await submitBuild(w);
  const confirmation = w.to(member.id).at(-1);
  assert.ok(confirmation.text.includes('ساخته‌ت رسید'));
  await w.flow.handleCallback(callback(member, member.id, 'close:msg', confirmation.message_id));
  assert.ok(w.deleted.some((d) => d.chat_id === member.id && d.message_id === confirmation.message_id));
  assert.equal(await w.store.getSetting(`transient:${member.id}`), null);
});

test('section navigation edits one message; back returns to SHORT menu, not welcome', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(privateMsg(member, '/start'));
  await w.flow.handleMessage(privateMsg(member, MENU_BUTTONS.rules));
  const section = w.to(member.id)[1];
  await w.flow.handleCallback(callback(member, member.id, 'nav:links', section.message_id));
  assert.ok(section.text.includes('از اینجا شروع کن'));
  await w.flow.handleCallback(callback(member, member.id, 'nav:home', section.message_id));
  assert.ok(section.text.includes('منوی اصلی'));
  assert.ok(!section.text.includes('خوش اومدی'));
  assert.equal(w.to(member.id).length, 2); // welcome + one section, nothing stacked
  assert.equal(welcomeCount(w), 1);
});

test('submission flow: intake -> dashboard + card -> publish -> channel + archive topic, card cleared', async () => {
  const w = makeWorld();
  const sub = await submitBuild(w);
  assert.equal(sub.status, 'pending');
  assert.ok(dashboardOf(w), 'dashboard created above the card');
  const card = cardOf(w, sub);
  assert.ok(buttonsOf(card).includes(`bpub:${sub.id}`));
  assert.equal(w.to(cfg.channelId).length, 0);
  assert.equal(w.to(cfg.archiveId).length, 0);

  await w.flow.handleCallback(callback(owner, cfg.controlId, `bpub:${sub.id}`, card.message_id));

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
  // Record went into the ساخته‌ها topic.
  assert.deepEqual(w.topics.map((t) => t.name), ['🚀 ساخته‌ها']);
  assert.equal(records[0].message_thread_id, w.topics[0].message_thread_id);
  assert.ok(w.deleted.some((d) => d.chat_id === cfg.controlId && d.message_id === card.message_id));
  assertSeparateNotification(w, 'منتشر شد');

  // Deciding twice is refused.
  await w.flow.handleCallback(callback(owner, cfg.controlId, `bpub:${sub.id}`, card.message_id));
  assert.equal(w.to(cfg.channelId).length, 1);
});

test('reject flow: archive record, member notified, nothing on channel', async () => {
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

test('blocked member: pending build stops intake at the door with a clear reason', async () => {
  const w = makeWorld();
  await submitBuild(w);
  await w.flow.handleMessage(privateMsg(member, MENU_BUTTONS.build));
  const section = w.to(member.id).at(-1);
  assert.ok(section.text.includes('صف بررسی'));
  assert.ok(section.text.includes('ساخته‌های من'));
  assert.equal(await w.store.getSetting(`pending_submission:${member.id}`), null);
  assert.equal(w.submissions.length, 1);
});

test('duplicate text at preview confirm: blocked on prompt screen, intake cleared', async () => {
  const w = makeWorld();
  const text = 'ابزار یکسان برای تست تکراری بودن ارسال ساخته';
  await toPreview(w, member, text);
  // A pending copy appears before ✅ (race): confirm must refuse.
  await w.store.insertSubmission({
    kind: 'build', user_id: member.id, username: 'sara', display_name: 'Sara',
    text, status: 'pending', created_at: Date.now(),
  });
  const preview = w.to(member.id).at(-1);
  await w.flow.handleCallback(callback(member, member.id, 'preview:send', preview.message_id));
  assert.equal(w.submissions.length, 1);
  assert.ok(preview.text.includes('قبلاً فرستاده‌ای'));
  assert.ok(preview.text.includes('ساخته‌ت را بفرست'));
  assert.equal(await w.store.getSetting(`pending_submission:${member.id}`), null);
});

test('media intake: photo+caption build, preview is the photo, card is the photo, publish to channel', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(privateMsg(member, '/build'));
  const prompt = w.to(member.id).at(-1);
  await w.flow.handleMessage(privateMedia(member, 'photo', 'اسکرین‌شات ابزار تست شبکه من، لینک در گیت‌هاب', 'ph1'));
  // Preview replaces the prompt section with the media message.
  assert.ok(w.deleted.some((d) => d.chat_id === member.id && d.message_id === prompt.message_id));
  const preview = w.to(member.id).at(-1);
  assert.equal(preview.method, 'sendPhoto');
  assert.ok(preview.caption.includes('پیش‌نمایش'));
  assert.ok(preview.caption.includes('#ساخته_من'));
  assert.deepEqual(buttonsOf(preview), ['preview:send', 'preview:restart', 'preview:cancel']);
  assert.equal(w.submissions.length, 0);

  const sub = await confirmPreview(w);
  assert.equal(sub.media_type, 'photo');
  assert.equal(sub.media_file_id, 'ph1');
  assert.equal(sub.photo_file_id, 'ph1');
  // Media preview deleted, transient confirmation sent instead.
  assert.ok(w.deleted.some((d) => d.chat_id === member.id && d.message_id === preview.message_id));
  assert.ok(w.to(member.id).at(-1).text.includes('ساخته‌ت رسید'));
  const card = cardOf(w, sub);
  assert.equal(card.method, 'sendPhoto');
  assert.equal(card.photo, 'ph1');

  await w.flow.handleCallback(callback(owner, cfg.controlId, `bpub:${sub.id}`, card.message_id));
  const posts = w.to(cfg.channelId);
  assert.equal(posts[0].method, 'sendPhoto');
  assert.ok(posts[0].caption.includes('#ساخته_من'));
  const records = w.to(cfg.archiveId);
  assert.equal(records[0].method, 'sendPhoto');
  assert.equal(w.topics[0].name, '🚀 ساخته‌ها');
});

test('media intake: document without caption, then explanation, preview, confirm', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(privateMsg(member, '/build'));
  await w.flow.handleMessage(privateMedia(member, 'document', '', 'doc1'));
  assert.equal(w.submissions.length, 0);
  assert.ok(w.to(member.id).at(-1).text.includes('فایل رسید'));
  await w.flow.handleMessage(privateMsg(member, 'این فایل ابزار تست شبکه من است، سورسش در گیت‌هاب است'));
  const preview = w.to(member.id).at(-1);
  assert.equal(preview.method, 'sendDocument');
  assert.equal(w.submissions.length, 0);
  const sub = await confirmPreview(w);
  assert.equal(sub.media_type, 'document');
  assert.equal(sub.media_file_id, 'doc1');
  const card = cardOf(w, sub);
  assert.equal(card.method, 'sendDocument');
  await w.flow.handleCallback(callback(owner, cfg.controlId, `bpub:${sub.id}`, card.message_id));
  assert.equal(w.to(cfg.channelId)[0].method, 'sendDocument');
  assert.equal(w.to(cfg.archiveId)[0].method, 'sendDocument');
});

test('unsupported sticker: transient error with ✖️, intake stays open, error dies on next message', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(privateMsg(member, '/build'));
  const prompt = w.to(member.id).at(-1);
  await w.flow.handleMessage(privateMsg(member, '', { sticker: { file_id: 'st1' } }));
  const error = w.to(member.id).at(-1);
  assert.ok(error.text.includes('قبول نیست'));
  assert.deepEqual(buttonsOf(error), ['close:msg']);
  assert.ok(prompt.text.includes('ساخته‌ت را بفرست')); // prompt untouched
  await w.flow.handleMessage(privateMedia(member, 'video', 'دموی ابزار جدیدم را ببینید، لینک در گیت‌هاب', 'vid1'));
  assert.ok(w.deleted.some((d) => d.chat_id === member.id && d.message_id === error.message_id));
  const preview = w.to(member.id).at(-1);
  assert.equal(preview.method, 'sendVideo');
  const sub = await confirmPreview(w);
  assert.equal(sub.media_type, 'video');
  assert.equal(cardOf(w, sub).method, 'sendVideo');
});

test('single section: opening rules replaces a media preview section', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(privateMsg(member, '/build'));
  await w.flow.handleMessage(privateMedia(member, 'photo', 'عکس ساخته من با توضیح کافی و لینک', 'ph2'));
  const preview = w.to(member.id).at(-1);
  await w.flow.handleMessage(privateMsg(member, MENU_BUTTONS.rules));
  assert.ok(w.deleted.some((d) => d.chat_id === member.id && d.message_id === preview.message_id));
  assert.ok(w.to(member.id).at(-1).text.includes('قوانین'));
  assert.equal(await w.store.getSetting(`pending_submission:${member.id}`), null);
});

test('long text: card splits with buttons on last part; reject deletes all parts; archive keeps full text', async () => {
  const w = makeWorld();
  const long = ('شروع ' + 'الف '.repeat(1100) + 'پایان‌متن').slice(0, 4096);
  const sub = await submitBuild(w, member, long);
  const parts = w.to(cfg.controlId).filter((m) => m !== dashboardOf(w));
  assert.ok(parts.length >= 2, 'card split into parts');
  assert.ok(parts.every((p) => (p.text || '').length <= 4096));
  assert.deepEqual(buttonsOf(parts.at(-1)), [`bpub:${sub.id}`, `bmsg:${sub.id}`, `brej:${sub.id}`]);
  assert.deepEqual(buttonsOf(parts[0]), []);

  await w.flow.handleCallback(callback(owner, cfg.controlId, `brej:${sub.id}`, parts.at(-1).message_id));
  for (const p of parts) {
    assert.ok(w.deleted.some((d) => d.chat_id === cfg.controlId && d.message_id === p.message_id));
  }
  const archiveText = w.to(cfg.archiveId).map((m) => m.text).join('\n');
  assert.ok(archiveText.length > 4096);
  assert.ok(w.to(cfg.archiveId).every((m) => m.message_thread_id === w.topics[0].message_thread_id));
  assertSeparateNotification(w, 'منتشر نشد');
});

test('media caption overflow: caption header+start, full text follows with buttons, both deleted on resolve', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(privateMsg(member, '/build'));
  await w.flow.handleMessage(privateMedia(member, 'photo', '', 'ph9'));
  const longText = 'توضیح کامل ساخته: ' + 'ب'.repeat(2000) + ' انتهای توضیح';
  await w.flow.handleMessage(privateMsg(member, longText));
  const sub = await confirmPreview(w);
  const parts = w.to(cfg.controlId).filter((m) => m !== dashboardOf(w));
  assert.equal(parts.length, 2);
  assert.equal(parts[0].method, 'sendPhoto');
  assert.ok(parts[0].caption.length <= 1024);
  assert.deepEqual(buttonsOf(parts[0]), []);
  assert.ok(parts[1].text.includes('انتهای توضیح'));
  assert.ok(buttonsOf(parts[1]).includes(`bpub:${sub.id}`));

  await w.flow.handleCallback(callback(owner, cfg.controlId, `bpub:${sub.id}`, parts[1].message_id));
  assert.equal(sub.status, 'published');
  for (const p of parts) {
    assert.ok(w.deleted.some((d) => d.chat_id === cfg.controlId && d.message_id === p.message_id));
  }
  const records = w.to(cfg.archiveId);
  assert.equal(records[0].method, 'sendPhoto');
  assert.ok(records.map((m) => m.text || m.caption || '').join('\n').includes('انتهای توضیح'));
});

test('my builds: statuses with channel link, withdraw deletes control card + archive one-liner', async () => {
  const w = makeWorld();
  const sub = await submitBuild(w);
  const card = cardOf(w, sub);
  await w.flow.handleMessage(privateMsg(member, MENU_BUTTONS.mine));
  let section = w.to(member.id).at(-1);
  assert.ok(section.text.includes('⏳ در بررسی'));
  assert.ok(buttonsOf(section).includes(`withdraw:${sub.id}`));
  assert.ok(buttonsOf(section).includes('mine:refresh'));

  await w.flow.handleCallback(callback(member, member.id, `withdraw:${sub.id}`, section.message_id));
  assert.equal(sub.status, 'withdrawn');
  assert.ok(w.deleted.some((d) => d.chat_id === cfg.controlId && d.message_id === card.message_id));
  const records = w.to(cfg.archiveId);
  assert.equal(records.length, 1);
  assert.ok(records[0].text.includes('پس گرفته شد'));
  assert.ok(!records[0].text.includes('\n')); // one-liner
  assert.equal(w.topics[0].name, '🚀 ساخته‌ها');
  section = w.to(member.id).at(-1);
  assert.ok(section.text.includes('🗑 پس گرفته شد'));

  // Published build shows ✅ + channel link, no withdraw button.
  const sub2 = await submitBuild(w, member, 'ساخته دوم من برای انتشار در کانال با لینک');
  await w.flow.handleCallback(callback(owner, cfg.controlId, `bpub:${sub2.id}`));
  await w.flow.handleMessage(privateMsg(member, MENU_BUTTONS.mine));
  section = w.to(member.id).at(-1);
  assert.ok(section.text.includes('✅ منتشر شد'));
  assert.ok(section.text.includes(`t.me/erffan_hub/${w.to(cfg.channelId)[0].message_id}`));
  assert.ok(!buttonsOf(section).some((d) => d.startsWith('withdraw:')));
  // Latest first.
  assert.ok(section.text.indexOf(`#${sub2.id}`) < section.text.indexOf(`#${sub.id}`));
});

test('legacy question card: tap deletes card + toast, row untouched, nothing published', async () => {
  const w = makeWorld();
  const legacy = await w.store.insertSubmission({
    kind: 'question', user_id: member.id, username: 'sara', display_name: 'Sara',
    text: 'سؤال قدیمی از نسخه قبل', status: 'pending',
    control_message_id: 777, created_at: Date.now(),
  });
  await w.store.setSetting(`card_msgs:${legacy.id}`, JSON.stringify([777]));
  for (const action of ['qans', 'qpub', 'qclose', 'ok', 'no']) {
    await w.store.setSetting(`card_msgs:${legacy.id}`, JSON.stringify([777]));
    await w.flow.handleCallback(callback(owner, cfg.controlId, `${action}:${legacy.id}`, 777));
    assert.ok(w.answered.at(-1).text.includes('بخش سؤال حذف شده'), action);
  }
  assert.ok(w.deleted.some((d) => d.chat_id === cfg.controlId && d.message_id === 777));
  assert.equal(legacy.status, 'pending'); // row untouched
  assert.equal(w.to(cfg.channelId).length, 0);
  assert.equal(w.to(cfg.groupId).length, 0);
  assert.equal(w.to(cfg.archiveId).length, 0);
  assert.equal(w.topics.length, 0); // no questions topic ever created
});

test('cancel message-to-maker restores the full card, no duplicates left behind', async () => {
  const w = makeWorld();
  const sub = await submitBuild(w);
  const card = cardOf(w, sub);
  await w.flow.handleCallback(callback(owner, cfg.controlId, `bmsg:${sub.id}`, card.message_id));
  assert.ok(card.text.includes('پیامت به سازنده'));
  await w.flow.handleCallback(callback(owner, cfg.controlId, 'cancelreply', card.message_id));
  assert.equal(sub.status, 'pending');
  const restored = cardOf(w, sub);
  assert.ok(restored.text.includes('ساخته جدید'));
  assert.ok(w.deleted.some((d) => d.chat_id === cfg.controlId && d.message_id === card.message_id));
  await w.flow.handleMessage(controlMsg(owner, 'سلام'));
  assert.equal(sub.status, 'pending');
});

test('build flow: message maker (media allowed), card returns, publish still works', async () => {
  const w = makeWorld();
  const sub = await submitBuild(w);
  const card = cardOf(w, sub);
  assert.deepEqual(buttonsOf(card), [`bpub:${sub.id}`, `bmsg:${sub.id}`, `brej:${sub.id}`]);
  await w.flow.handleCallback(callback(owner, cfg.controlId, `bmsg:${sub.id}`, card.message_id));
  await w.flow.handleMessage(controlMsg(owner, 'لینک دمو را هم اضافه کن تا منتشر کنم.'));
  assert.equal(sub.status, 'pending');
  assertSeparateNotification(w, 'پیام عرفان');
  assert.ok(cardOf(w, sub).text.includes('ساخته جدید'));
  await w.flow.handleCallback(callback(owner, cfg.controlId, `bpub:${sub.id}`));
  assert.equal(sub.status, 'published');
  assert.equal(w.to(cfg.channelId).length, 1);
});

test('dashboard: one edited message with counts, toggles and view buttons', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(controlMsg(owner, '/start'));
  const dash = dashboardOf(w);
  assert.ok(dash);
  assert.deepEqual(buttonsOf(dash), ['dash:pending', 'dash:stats', 'dash:settings']);
  assert.ok(dash.text.includes('ساخته در انتظار: 0'));
  assert.ok(!dash.text.includes('سؤال در انتظار'));
  assert.ok(dash.text.includes('تمیزکننده: روشن'));

  const sub = await submitBuild(w);
  assert.equal(w.to(cfg.controlId).length, 2); // dashboard + card, no second dashboard
  assert.ok(dash.text.includes('ساخته در انتظار: 1')); // refreshed in place

  await w.flow.handleCallback(callback(owner, cfg.controlId, 'dash:pending', dash.message_id));
  assert.ok(dash.text.includes('در صف بررسی'));
  await w.flow.handleCallback(callback(owner, cfg.controlId, 'dash:stats', dash.message_id));
  assert.ok(dash.text.includes('آمار کامیونیتی'));
  await w.flow.handleCallback(callback(owner, cfg.controlId, 'dash:settings', dash.message_id));
  assert.ok(dash.text.includes('تنظیمات'));
  await w.flow.handleCallback(callback(owner, cfg.controlId, 'dash:home', dash.message_id));
  assert.ok(dash.text.includes('اتاق فرمان'));
  // Still exactly one dashboard message; owner commands deleted.
  await w.flow.handleMessage(controlMsg(owner, '/pending'));
  await w.flow.handleMessage(controlMsg(owner, '/stats'));
  assert.equal(w.to(cfg.controlId).length, 2); // dashboard + card
  assert.ok(w.deleted.filter((d) => d.chat_id === cfg.controlId && d.message_id === 60).length >= 3);
  assert.equal(sub.status, 'pending');
});

test('archive topics: each section created once and reused; stats snapshot goes to آمار', async () => {
  const w = makeWorld();
  const sub1 = await submitBuild(w);
  await w.flow.handleCallback(callback(owner, cfg.controlId, `bpub:${sub1.id}`));
  const sub2 = await submitBuild(w, owner, 'ابزار دوم من برای تست ربات و انتشار در کانال');
  await w.flow.handleCallback(callback(owner, cfg.controlId, `bpub:${sub2.id}`));
  assert.deepEqual(w.topics.map((t) => t.name), ['🚀 ساخته‌ها']); // created once, cached
  assert.ok(w.to(cfg.archiveId).every((m) => m.message_thread_id === w.topics[0].message_thread_id));

  await w.flow.handleMessage(controlMsg(owner, '/stats'));
  await w.flow.handleCallback(callback(owner, cfg.controlId, 'stats:archive'));
  assert.deepEqual(w.topics.map((t) => t.name), ['🚀 ساخته‌ها', '📊 آمار']);
  assert.ok(w.to(cfg.archiveId).at(-1).text.includes('آمار کامیونیتی'));
});

test('archive fallback: no forum topics -> General with section hashtag header, record kept', async () => {
  const w = makeWorld({ forum: false });
  const sub = await submitBuild(w);
  await w.flow.handleCallback(callback(owner, cfg.controlId, `bpub:${sub.id}`));
  assert.equal(sub.status, 'published');
  const records = w.to(cfg.archiveId);
  assert.equal(records.length, 1);
  assert.equal(records[0].message_thread_id, undefined);
  assert.ok(records[0].text.includes('📂 بخش: 🚀 ساخته‌ها #ساخته‌ها'));
  assert.ok(records[0].text.includes('منتشر شد'));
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

test('anti-spam: new-member link deleted + archived in گزارش‌ها, repeat offender alerts with ban button', async () => {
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
  assert.equal(w.deleted.filter((d) => d.chat_id === cfg.groupId).length, 4);
  assert.equal(w.to(cfg.archiveId).length, 3);
  assert.equal(w.topics[0].name, '🛡 گزارش‌ها');
  const alerts = w.to(cfg.controlId).filter((m) => (m.text || '').includes('اسپم تکراری'));
  assert.equal(alerts.length, 1);
  assert.deepEqual(buttonsOf(alerts[0]), [`banuser:${member.id}`, 'ack']);

  await w.flow.handleCallback(callback(owner, cfg.controlId, `banuser:${member.id}`, alerts[0].message_id));
  assert.deepEqual(w.banned, [{ chat_id: cfg.groupId, user_id: member.id }]);
  assert.ok(w.deleted.some((d) => d.chat_id === cfg.controlId && d.message_id === alerts[0].message_id));
});

test('anti-spam leaves normal discussion and the owner alone', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(groupMsg(member, 'سلام، کسی با هایپرلند کار کرده؟'));
  await w.flow.handleMessage(groupMsg(owner, 'لینک کانال t.me/erffan_hub'));
  assert.equal(w.deleted.length, 0);
  assert.equal(w.events.length, 0);
});

test('/report: compact card; حذف و بن deletes message, bans sender, archives full text', async () => {
  const w = makeWorld();
  const spammer = { id: 9, first_name: 'Spam', username: 'spammer' };
  await w.flow.handleMessage(
    groupMsg(member, '/report', {
      message_id: 90,
      reply_to_message: { message_id: 89, from: spammer, text: 'تبلیغ نامناسب و بلند برای تست گزارش' },
    }),
  );
  assert.equal(w.reports.length, 1);
  const card = w.to(cfg.controlId).find((m) => (m.text || '').includes('گزارش #'));
  assert.ok(card);
  assert.deepEqual(buttonsOf(card), [`repdel:${w.reports[0].id}`, `repok:${w.reports[0].id}`]);
  assert.ok(w.deleted.some((d) => d.message_id === 90)); // /report cleaned from group

  await w.flow.handleCallback(callback(owner, cfg.controlId, `repdel:${w.reports[0].id}`, card.message_id));
  assert.equal(w.reports[0].status, 'deleted');
  assert.ok(w.deleted.some((d) => d.chat_id === cfg.groupId && d.message_id === 89));
  assert.deepEqual(w.banned, [{ chat_id: cfg.groupId, user_id: 9 }]);
  assert.ok(w.to(cfg.archiveId)[0].text.includes('حذف و فرستنده بن شد'));
  assert.ok(w.to(cfg.archiveId)[0].text.includes('تبلیغ نامناسب و بلند'));
  assert.ok(w.deleted.some((d) => d.chat_id === cfg.controlId && d.message_id === card.message_id));
});

test('archive group: owner message becomes a tagged idea, original removed; non-owner ignored', async () => {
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

test('owner tools on dashboard: settings toggle actually disables the cleaner', async () => {
  const w = makeWorld();
  await submitBuild(w);
  await w.flow.handleMessage(controlMsg(owner, '/stats'));
  assert.ok(dashboardOf(w).text.includes('اعضای کانال: 10'));
  await w.flow.handleMessage(controlMsg(owner, '/settings'));
  await w.flow.handleCallback(callback(owner, cfg.controlId, 'set:cleaner'));
  assert.equal(await w.store.getSetting('cleaner'), '0');
  const before = w.deleted.length;
  await w.flow.handleMessage({
    message_id: 71,
    from: member,
    chat: { id: cfg.groupId, type: 'supergroup' },
    new_chat_members: [{ id: 8, first_name: 'New' }],
  });
  assert.equal(w.deleted.length, before);
});

test('regression: blocked member is not trapped; plain text shows short menu', async () => {
  const w = makeWorld();
  await submitBuild(w);
  await w.flow.handleMessage(privateMsg(member, '/build'));
  assert.ok(w.to(member.id).at(-1).text.includes('صف بررسی'));
  await w.flow.handleMessage(privateMsg(member, 'سلام'));
  assert.ok(w.to(member.id).at(-1).text.includes('منوی اصلی'));
  assert.equal(welcomeCount(w), 0);
  assert.equal(await w.store.getSetting(`pending_submission:${member.id}`), null);
  assert.equal(w.submissions.length, 1);
});

test('regression: too-short build shows transient error, intake survives, retry reaches preview', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(privateMsg(member, '/build'));
  const prompt = w.to(member.id).at(-1);
  await w.flow.handleMessage(privateMsg(member, 'کمک'));
  const error = w.to(member.id).at(-1);
  assert.ok(error.text.includes('خیلی کوتاه'));
  assert.deepEqual(buttonsOf(error), ['close:msg']);
  assert.ok(prompt.text.includes('ساخته‌ت را بفرست'));
  await w.flow.handleMessage(privateMsg(member, 'ابزار تست شبکه ساختم، لینکش در گیت‌هاب من است'));
  assert.ok(w.deleted.some((d) => d.chat_id === member.id && d.message_id === error.message_id));
  assert.ok(prompt.text.includes('پیش‌نمایش'));
  const sub = await confirmPreview(w);
  assert.equal(sub.status, 'pending');
});

test('owner can test his own bot: rate limits never block the owner', async () => {
  const w = makeWorld();
  await submitBuild(w, owner, 'ساخته آزمایشی اول برای تست ربات خودم با لینک');
  await submitBuild(w, owner, 'ساخته آزمایشی دوم برای تست ربات خودم با لینک');
  assert.equal(w.submissions.length, 2);
});

test('/pending resend replaces the card parts instead of duplicating', async () => {
  const w = makeWorld();
  const sub = await submitBuild(w);
  const firstCard = cardOf(w, sub);
  await w.flow.handleCallback(callback(owner, cfg.controlId, `resend:${sub.id}`));
  assert.ok(w.deleted.some((d) => d.chat_id === cfg.controlId && d.message_id === firstCard.message_id));
  assert.notEqual(sub.control_message_id, firstCard.message_id);
  assert.ok(cardOf(w, sub));
});

test('legacy ok/no buttons on a build still resolve sensibly', async () => {
  const w = makeWorld();
  const b1 = await submitBuild(w);
  await w.flow.handleCallback(callback(owner, cfg.controlId, `no:${b1.id}`));
  assert.equal(b1.status, 'rejected');
  const b2 = await submitBuild(w, member, 'ساخته دوم من برای تست دکمه قدیمی انتشار');
  await w.flow.handleCallback(callback(owner, cfg.controlId, `ok:${b2.id}`));
  assert.equal(b2.status, 'published');
});
