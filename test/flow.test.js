import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFlow } from '../tgcloud/lib/flow.js';
import { resolveConfig, welcomeText } from '../tgcloud/lib/pure.js';

function makeWorld(cfg = resolveConfig({}), { richFails = false } = {}) {
  const calls = [];
  const sent = [];
  const edited = [];
  const deleted = [];
  const answered = [];
  let nextMessageId = 100;
  const api = {
    async sendRichMessage(args) {
      calls.push(['sendRichMessage', args]);
      if (richFails) {
        throw Object.assign(new Error('Bad Request'), { code: 400 });
      }
      const message_id = nextMessageId++;
      sent.push({ message_id, ...args });
      return { message_id };
    },
    async sendMessage(args) {
      calls.push(['sendMessage', args]);
      const message_id = nextMessageId++;
      sent.push({ message_id, ...args });
      return { message_id };
    },
    async editMessageText(args) {
      calls.push(['editMessageText', args]);
      edited.push(args);
      const m = sent.find((x) => x.chat_id === args.chat_id && x.message_id === args.message_id);
      if (!m) throw new Error('message to edit not found');
      m.text = args.text;
      m.rich_message = args.rich_message;
      m.reply_markup = args.reply_markup;
      return true;
    },
    async deleteMessage(args) {
      calls.push(['deleteMessage', args]);
      deleted.push(args);
      return true;
    },
    async answerCallbackQuery(args) {
      calls.push(['answerCallbackQuery', args]);
      answered.push(args);
      return true;
    },
  };
  const settings = new Map();
  const store = {
    async getSetting(k) {
      return settings.has(k) ? settings.get(k) : null;
    },
    async setSetting(k, v) {
      settings.set(k, v);
    },
  };
  return { flow: createFlow({ api, store, cfg }), calls, sent, edited, deleted, answered, settings };
}

const privateMsg = (id, text = '/start') => ({
  message_id: id,
  chat: { id: 7, type: 'private' },
  from: { id: 7, first_name: 'Sara' },
  text,
});

const richButtons = (msg) =>
  msg.rich_message.blocks.filter((b) => b.type === 'buttons').flatMap((b) => b.buttons);

test('/start sends the welcome with rich URL buttons inside, deletes the command', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(privateMsg(1));
  assert.equal(w.sent.length, 1);
  assert.equal(w.sent[0].chat_id, 7);
  assert.equal(w.sent[0].reply_markup, undefined); // buttons live inside
  assert.equal(w.sent[0].rich_message.is_rtl, true);
  const paragraphs = w.sent[0].rich_message.blocks
    .filter((b) => b.type === 'paragraph')
    .map((b) => b.text)
    .join('\n\n');
  assert.equal(paragraphs, welcomeText());
  const buttons = richButtons(w.sent[0]);
  assert.equal(buttons[0].url, 'https://t.me/erffan_hub?direct');
  assert.equal(buttons[0].style, 'primary');
  assert.equal(buttons[1].style, 'success');
  assert.deepEqual(w.deleted, [{ chat_id: 7, message_id: 1 }]);
});

test('rich rejected by Telegram → same welcome as inline keyboard', async () => {
  const w = makeWorld(resolveConfig({}), { richFails: true });
  await w.flow.handleMessage(privateMsg(1));
  assert.equal(w.sent.length, 1);
  assert.equal(w.sent[0].text, welcomeText());
  const buttons = w.sent[0].reply_markup.inline_keyboard.flat();
  assert.equal(buttons.length, 4);
  assert.equal(buttons[0].url, 'https://t.me/erffan_hub?direct');
});

test('repeat messages edit the same welcome — never stacks', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(privateMsg(1, '/start'));
  await w.flow.handleMessage(privateMsg(2, '/help'));
  await w.flow.handleMessage(privateMsg(3, 'سلام'));
  assert.equal(w.sent.length, 1);
  assert.equal(w.edited.length, 2);
  assert.ok(w.edited.every((e) => e.message_id === w.sent[0].message_id));
  assert.ok(w.edited.every((e) => e.rich_message && !e.reply_markup));
});

test('welcome deleted by user is replaced, old id cleaned up', async () => {
  const w = makeWorld();
  await w.flow.handleMessage(privateMsg(1));
  w.sent.length = 0; // user deleted the welcome; edit will fail
  await w.flow.handleMessage(privateMsg(2));
  assert.equal(w.sent.length, 1);
  assert.ok(w.deleted.some((d) => d.message_id === 100));
});

test('group and channel messages are ignored completely', async () => {
  const w = makeWorld();
  for (const type of ['group', 'supergroup', 'channel']) {
    await w.flow.handleMessage({
      message_id: 5,
      chat: { id: -1002, type },
      from: { id: 9 },
      text: '/start',
      new_chat_members: [{ id: 9 }],
    });
  }
  await w.flow.handleMessage(null);
  await w.flow.handleMessage({});
  assert.equal(w.calls.length, 0);
});

test('legacy callback: toast + message deleted, nothing else', async () => {
  const w = makeWorld();
  await w.flow.handleCallback({
    id: 'q1',
    data: 'rep:del:3',
    from: { id: 7 },
    message: { message_id: 55, chat: { id: 7, type: 'private' } },
  });
  assert.deepEqual(w.answered, [{ callback_query_id: 'q1', text: 'این بخش حذف شده' }]);
  assert.deepEqual(w.deleted, [{ chat_id: 7, message_id: 55 }]);
  assert.equal(w.sent.length, 0);
});

test('zero config still sends the default welcome', async () => {
  const w = makeWorld(resolveConfig({ CHANNEL_URL: '', GROUP_URL: '', SITE_URL: '' }));
  await w.flow.handleMessage(privateMsg(1));
  assert.equal(richButtons(w.sent[0]).length, 3);
});
