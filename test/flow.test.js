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
  message: { message_id: messageId, chat: { id: chatId, type: 'supergroup' } },
});

const buttonsOf = (m) => (m?.reply_markup?.inline_keyboard || []).flat().map((b) => b.callback_data);
const cardOf = (w, sub) =>
  w.to(cfg.controlId).find((m) => buttonsOf(m).some((d) => d.endsWith(`:${sub.id}`)));
// Dashboard is always created before any card/alert, so it is the
// first control message; its text changes with the current view.
const dashboardOf = (w) => w.to(cfg.controlId)[0];
const welcomeCount = (w, userId = member.id) =>
  w.to(userId).filter((m) => (m.text || '').includes('خوش اومدی')).length;

// v3.2.0: notifications are separate standalone messages with no
// buttons, and NOTHING (welcome/menu) is resent after them.
function assertSeparateNotification(w, needle, userId = member.id) {
  const msgs = w.to(userId);
  const note = msgs.find((m) => (m.text || m.caption || '').includes(needle));
  assert.ok(note, `notification containing ${needle}`);
  assert.equal(note.reply_markup, undefined);
  assert.ok(!w.edited.some((e) => e.message_id === note.message_id));
  const after = msgs.slice(msgs.indexOf(note) + 1);
  assert.ok(!after.some((m) => (m.text || '').includes('خوش اومدی')), 'no welcome resend');
  return note;
}

async function submitBuild(w, from = member, text = 'یک ابزار تست شبکه ساختم، لینکش در گیت‌هاب من است') {
  await w.flow.handleMessage(privateMsg(from, '/build'));
  await w.flow.handleMessage(privateMsg(from, text));
  return w.submissions[w.submissions.length - 1];
}

async function submitQuestion(w, from = member, text = 'چطور روی اومارچی کیبورد فارسی را فعال کنم؟') {
  await w.flow.handleMessage(privateMsg(from, '/question'));
  await w.flow.handleMessage(privateMsg(from, text));
  return w.submissions[w.submissions.length - 1];
}

test('/start: ONE welcome with persistent reply keyboard, five shelves', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(privateMsg(member, '/start'));
  const msgs = w.to(member.id);
  assert.equal(msgs.length, 1);
  const welcome = msgs[0];
  for (const tag of ['#یاد_بگیر', '#بساز', '#ابزار', '#کمک', '#ساخته_من']) {
    assert.ok(welcome.text.includes(tag));
  }
  const kb = welcome.reply_markup;
  assert.equal(kb.resize_keyboard, true);
  assert.equal(kb.is_persistent, true);
  assert.deepEqual(
    kb.keyboard.flat().map((b) => b.text),
    [MENU_BUTTONS.build, MENU_BUTTONS.question, MENU_BUTTONS.rules, MENU_BUTTONS.links],
  );
});

test('persistent keyboard taps open sections; welcome never resent after submit + answer', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(privateMsg(member, '/start'));
  const welcome = w.to(member.id)[0];

  await w.flow.handleMessage(privateMsg(member, MENU_BUTTONS.rules, { message_id: 11 }));
  assert.ok(w.deleted.some((d) => d.chat_id === member.id && d.message_id === 11)); // tap deleted
  const section = w.to(member.id)[1];
  assert.ok(section.text.includes('قوانین'));
  assert.deepEqual(buttonsOf(section), ['nav:home']);

  await w.flow.handleMessage(privateMsg(member, MENU_BUTTONS.question, { message_id: 12 }));
  assert.equal(w.to(member.id).length, 2); // same section edited to the prompt
  assert.ok(section.text.includes('سؤالت را بفرست'));

  await w.flow.handleMessage(privateMsg(member, 'چطور روی اومارچی کیبورد فارسی را فعال کنم؟'));
  const sub = w.submissions[0];
  // Prompt section deleted, one short separate confirmation.
  assert.ok(w.deleted.some((d) => d.chat_id === member.id && d.message_id === section.message_id));
  assertSeparateNotification(w, 'سؤالت رسید');
  assert.equal(welcomeCount(w), 1);
  assert.ok(welcome.text.includes('خوش اومدی')); // welcome untouched

  await w.flow.handleCallback(callback(owner, cfg.controlId, `qans:${sub.id}`, cardOf(w, sub).message_id));
  await w.flow.handleMessage(controlMsg(owner, 'در فایل input.lua مقدار kb_layout را us,ir بگذار.'));
  assertSeparateNotification(w, 'جواب سؤالت رسید');
  assert.equal(welcomeCount(w), 1); // still exactly one welcome, ever
  // Member chat = welcome + (deleted) section + confirmation + answer.
  assert.equal(w.to(member.id).length, 4);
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

test('duplicate pending submission is blocked', async () => {
  const w = makeWorld();
  await submitBuild(w);
  await w.flow.handleMessage(privateMsg(member, '/question'));
  await w.flow.handleMessage(privateMsg(member, 'یک سؤال کامل و بلند درباره شروع کار دارم'));
  assert.equal(w.submissions.length, 1);
});

test('media intake: photo+caption question, card is the photo, publish to group as photo', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(privateMsg(member, '/question'));
  await w.flow.handleMessage(privateMedia(member, 'photo', 'این خطای کیبورد فارسی است، چطور حلش کنم؟', 'ph1'));
  const sub = w.submissions[0];
  assert.equal(sub.media_type, 'photo');
  assert.equal(sub.media_file_id, 'ph1');
  assert.equal(sub.photo_file_id, 'ph1');
  const card = cardOf(w, sub);
  assert.equal(card.method, 'sendPhoto');
  assert.equal(card.photo, 'ph1');
  assert.ok(card.caption.includes('خطای کیبورد'));

  await w.flow.handleCallback(callback(owner, cfg.controlId, `qpub:${sub.id}`, card.message_id));
  const posts = w.to(cfg.groupId);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].method, 'sendPhoto');
  assert.ok(posts[0].caption.includes('#کمک'));
  // Archive preserves the media itself in the سؤال‌ها topic.
  const records = w.to(cfg.archiveId);
  assert.equal(records[0].method, 'sendPhoto');
  assert.equal(records[0].photo, 'ph1');
  assert.equal(w.topics[0].name, '🆘 سؤال‌ها');
});

test('media intake: document without caption, then explanation text combines', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(privateMsg(member, '/build'));
  await w.flow.handleMessage(privateMedia(member, 'document', '', 'doc1'));
  assert.equal(w.submissions.length, 0); // waiting for explanation
  const section = w.to(member.id).at(-1);
  assert.ok(section.text.includes('فایل رسید'));
  await w.flow.handleMessage(privateMsg(member, 'این فایل ابزار تست شبکه من است، سورسش در گیت‌هاب است'));
  const sub = w.submissions[0];
  assert.equal(sub.media_type, 'document');
  assert.equal(sub.media_file_id, 'doc1');
  const card = cardOf(w, sub);
  assert.equal(card.method, 'sendDocument');
  assert.equal(card.document, 'doc1');

  await w.flow.handleCallback(callback(owner, cfg.controlId, `bpub:${sub.id}`, card.message_id));
  assert.equal(w.to(cfg.channelId)[0].method, 'sendDocument');
  assert.equal(w.to(cfg.archiveId)[0].method, 'sendDocument');
});

test('media intake: video+caption build; unsupported sticker keeps intake open', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(privateMsg(member, '/question'));
  await w.flow.handleMessage(privateMsg(member, '', { sticker: { file_id: 'st1' } }));
  assert.equal(w.submissions.length, 0);
  assert.ok(w.to(member.id).at(-1).text.includes('قبول نیست'));
  assert.ok(w.to(member.id).at(-1).text.includes('عکس، فایل یا ویدیو'));
  await w.flow.handleMessage(privateMsg(member, 'سؤال واقعی من درباره نصب اومارچی روی لپ‌تاپ است'));
  assert.equal(w.submissions.length, 1); // intake survived the sticker

  const w2 = makeWorld();
  await w2.flow.handleMessage(privateMsg(member, '/build'));
  await w2.flow.handleMessage(privateMedia(member, 'video', 'دموی ابزار جدیدم را ببینید، لینک در گیت‌هاب', 'vid1'));
  const sub = w2.submissions[0];
  assert.equal(sub.media_type, 'video');
  assert.equal(cardOf(w2, sub).method, 'sendVideo');
});

test('long text: card splits with buttons on last part; resolve deletes all parts; archive keeps full text', async () => {
  const w = makeWorld();
  const long = 'شروع ' + 'الف '.repeat(1100) + 'پایان‌متن';
  const sub = await submitQuestion(w, member, long.slice(0, 4096));
  const parts = w.to(cfg.controlId).filter((m) => m !== dashboardOf(w));
  assert.ok(parts.length >= 2, 'card split into parts');
  assert.ok(parts.every((p) => (p.text || '').length <= 4096));
  assert.deepEqual(buttonsOf(parts.at(-1)), [`qans:${sub.id}`, `qpub:${sub.id}`, `qclose:${sub.id}`]);
  assert.deepEqual(buttonsOf(parts[0]), []);

  await w.flow.handleCallback(callback(owner, cfg.controlId, `qclose:${sub.id}`, parts.at(-1).message_id));
  for (const p of parts) {
    assert.ok(w.deleted.some((d) => d.chat_id === cfg.controlId && d.message_id === p.message_id));
  }
  const archiveText = w.to(cfg.archiveId).map((m) => m.text).join('\n');
  assert.ok(archiveText.includes('پایان‌متن'.slice(0, 4)) || archiveText.length > 4096);
  assert.ok(w.to(cfg.archiveId).every((m) => m.message_thread_id === w.topics[0].message_thread_id));
});

test('media caption overflow: caption header+start, full text follows with buttons, both deleted on resolve', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(privateMsg(member, '/question'));
  await w.flow.handleMessage(privateMedia(member, 'photo', '', 'ph9'));
  const longText = 'توضیح کامل خطا: ' + 'ب'.repeat(2000) + ' انتهای توضیح';
  await w.flow.handleMessage(privateMsg(member, longText));
  const sub = w.submissions[0];
  const parts = w.to(cfg.controlId).filter((m) => m !== dashboardOf(w));
  assert.equal(parts.length, 2);
  assert.equal(parts[0].method, 'sendPhoto');
  assert.ok(parts[0].caption.length <= 1024);
  assert.deepEqual(buttonsOf(parts[0]), []);
  assert.ok(parts[1].text.includes('انتهای توضیح')); // full text, not truncated
  assert.ok(buttonsOf(parts[1]).includes(`qans:${sub.id}`));

  await w.flow.handleCallback(callback(owner, cfg.controlId, `qans:${sub.id}`, parts[1].message_id));
  await w.flow.handleMessage(controlMsg(owner, 'جواب کوتاه و کامل این است که تنظیمات را عوض کنی.'));
  assert.equal(sub.status, 'answered');
  for (const p of parts) {
    assert.ok(w.deleted.some((d) => d.chat_id === cfg.controlId && d.message_id === p.message_id));
  }
  // Archive: photo + full text preserved.
  const records = w.to(cfg.archiveId);
  assert.equal(records[0].method, 'sendPhoto');
  assert.ok(records.map((m) => m.text || m.caption || '').join('\n').includes('انتهای توضیح'));
});

test('question flow: owner answers privately, Q&A archived, card deleted', async () => {
  const w = makeWorld();
  const sub = await submitQuestion(w);
  const card = cardOf(w, sub);
  assert.deepEqual(buttonsOf(card), [`qans:${sub.id}`, `qpub:${sub.id}`, `qclose:${sub.id}`]);

  await w.flow.handleCallback(callback(owner, cfg.controlId, `qans:${sub.id}`, card.message_id));
  assert.ok(card.text.includes('جوابت را همین‌جا بفرست')); // waiting state in place

  await w.flow.handleMessage(controlMsg(owner, 'در فایل input.lua مقدار kb_layout را us,ir بگذار.'));
  assert.equal(sub.status, 'answered');
  assert.ok(sub.answer_text.includes('kb_layout'));
  const note = assertSeparateNotification(w, 'جواب سؤالت رسید');
  assert.ok(note.text.includes('kb_layout'));
  const records = w.to(cfg.archiveId);
  assert.equal(records.length, 1);
  assert.ok(records[0].text.includes('جواب داده شد'));
  assert.equal(records[0].reply_markup, undefined);
  assert.ok(w.deleted.some((d) => d.chat_id === cfg.controlId && d.message_id === card.message_id));
  assert.ok(w.deleted.some((d) => d.chat_id === cfg.controlId && d.message_id === 60));
});

test('answer with photo: asker gets the photo, archive keeps Q&A + answer media', async () => {
  const w = makeWorld();
  const sub = await submitQuestion(w);
  await w.flow.handleCallback(callback(owner, cfg.controlId, `qans:${sub.id}`, cardOf(w, sub).message_id));
  await w.flow.handleMessage({
    message_id: 61,
    from: owner,
    chat: { id: cfg.controlId, type: 'supergroup' },
    caption: 'تنظیمات را دقیقاً مثل این عکس بگذار',
    photo: [{ file_id: 'ans1', file_size: 5 }],
  });
  assert.equal(sub.status, 'answered');
  assert.equal(sub.answer_text, 'تنظیمات را دقیقاً مثل این عکس بگذار');
  const note = assertSeparateNotification(w, 'جواب سؤالت رسید');
  assert.equal(note.method, 'sendPhoto');
  assert.equal(note.photo, 'ans1');
  assert.ok(note.caption.includes('مثل این عکس'));
  const records = w.to(cfg.archiveId);
  assert.ok(records.some((m) => m.method === 'sendPhoto' && m.photo === 'ans1'));
  assert.ok(records.map((m) => m.text || '').join('\n').includes('مثل این عکس'));
});

test('question flow: publish to discussion group with #کمک, asker notified with link', async () => {
  const w = makeWorld();
  const sub = await submitQuestion(w);
  const card = cardOf(w, sub);
  await w.flow.handleCallback(callback(owner, cfg.controlId, `qpub:${sub.id}`, card.message_id));
  assert.equal(sub.status, 'published');
  const posts = w.to(cfg.groupId);
  assert.equal(posts.length, 1);
  assert.ok(posts[0].text.includes('#کمک'));
  assert.ok(posts[0].text.includes('@sara'));
  assert.equal(w.to(cfg.channelId).length, 0);
  assertSeparateNotification(w, `t.me/erffanhub/${posts[0].message_id}`);
  assert.ok(w.to(cfg.archiveId)[0].text.includes('بحث و کمک منتشر شد'));
  assert.ok(w.deleted.some((d) => d.chat_id === cfg.controlId && d.message_id === card.message_id));
});

test('cancel answer restores the full card, no duplicates left behind', async () => {
  const w = makeWorld();
  const sub = await submitQuestion(w);
  const card = cardOf(w, sub);
  await w.flow.handleCallback(callback(owner, cfg.controlId, `qans:${sub.id}`, card.message_id));
  assert.ok(card.text.includes('جوابت را'));
  await w.flow.handleCallback(callback(owner, cfg.controlId, 'cancelreply', card.message_id));
  assert.equal(sub.status, 'pending');
  const restored = cardOf(w, sub);
  assert.ok(restored.text.includes('سؤال جدید'));
  assert.ok(w.deleted.some((d) => d.chat_id === cfg.controlId && d.message_id === card.message_id));
  await w.flow.handleMessage(controlMsg(owner, 'سلام'));
  assert.equal(sub.status, 'pending'); // not captured after cancel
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
  assert.ok(dash.text.includes('سؤال در انتظار: 0'));
  assert.ok(dash.text.includes('تمیزکننده: روشن'));

  const sub = await submitQuestion(w);
  assert.equal(w.to(cfg.controlId).length, 2); // dashboard + card, no second dashboard
  assert.ok(dash.text.includes('سؤال در انتظار: 1')); // refreshed in place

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

test('regression: blocked intake clears state instead of trapping the member', async () => {
  const w = makeWorld();
  await submitBuild(w);
  await w.flow.handleMessage(privateMsg(member, '/question'));
  await w.flow.handleMessage(privateMsg(member, 'یک سؤال کامل و بلند درباره شروع کار دارم'));
  assert.equal(w.submissions.length, 1);
  assert.ok(w.to(member.id).at(-1).text.includes('صف بررسی'));
  await w.flow.handleMessage(privateMsg(member, 'سلام'));
  assert.ok(w.to(member.id).at(-1).text.includes('منوی اصلی')); // short menu, no welcome
  assert.equal(welcomeCount(w), 0);
  assert.equal(await w.store.getSetting(`pending_submission:${member.id}`), null);
});

test('regression: too-short question keeps intake and succeeds on retry', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(privateMsg(member, '/question'));
  await w.flow.handleMessage(privateMsg(member, 'کمک'));
  assert.equal(w.submissions.length, 0);
  assert.ok(w.to(member.id).at(-1).text.includes('خیلی کوتاه'));
  await w.flow.handleMessage(privateMsg(member, 'چطور روی اومارچی کیبورد فارسی را فعال کنم؟'));
  assert.equal(w.submissions.length, 1);
  assertSeparateNotification(w, 'سؤالت رسید');
});

test('owner can test his own bot: rate limits never block the owner', async () => {
  const w = makeWorld();
  await submitQuestion(w, owner, 'سؤال آزمایشی اول برای تست ربات خودم');
  await submitQuestion(w, owner, 'سؤال آزمایشی دوم برای تست ربات خودم');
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

test('legacy ok/no buttons still resolve sensibly', async () => {
  const w = makeWorld();
  const q = await submitQuestion(w);
  await w.flow.handleCallback(callback(owner, cfg.controlId, `no:${q.id}`));
  assert.equal(q.status, 'closed');
  const b = await submitBuild(w);
  await w.flow.handleCallback(callback(owner, cfg.controlId, `ok:${b.id}`));
  assert.equal(b.status, 'published');
});
