import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  callbackButton,
  copyButton,
  disabledButton,
  editRich,
  inlineKeyboard,
  richMessage,
  sendRich,
  urlButton,
} from '../tgcloud/lib/rich-buttons.js';

const rows = [
  [urlButton('کانال', 'https://t.me/erffan_hub', 'primary')],
  [
    copyButton('کپی لینک', 'https://t.me/erffan_hub', 'success'),
    callbackButton('لغو', 'cancel', 'danger'),
  ],
  [disabledButton('به‌زودی')],
];

test('richMessage: RTL paragraphs + centered button blocks inside', () => {
  const msg = richMessage('سلام 👋\n\nمتن دوم\nخط دوم', rows);
  assert.equal(msg.is_rtl, true);
  assert.deepEqual(msg.blocks[0], { type: 'paragraph', text: 'سلام 👋' });
  assert.deepEqual(msg.blocks[1], { type: 'paragraph', text: 'متن دوم\nخط دوم' });
  assert.equal(msg.blocks[2].type, 'buttons');
  assert.equal(msg.blocks[2].align, 'center');
  assert.deepEqual(msg.blocks[2].buttons[0], {
    text: 'کانال',
    url: 'https://t.me/erffan_hub',
    style: 'primary',
  });
  assert.deepEqual(msg.blocks[3].buttons[0].copy_text, {
    text: 'https://t.me/erffan_hub',
  });
  assert.deepEqual(msg.blocks[4].buttons[0].disabled, {});
});

test('builders validate style, callback bytes and copy length', () => {
  assert.throws(() => urlButton('x', 'https://e.com', 'pink'), TypeError);
  assert.throws(() => callbackButton('x', ''), TypeError);
  assert.throws(() => callbackButton('x', 'ع'.repeat(40)), TypeError); // 80 bytes
  assert.throws(() => copyButton('x', '  '), TypeError);
  assert.throws(() => copyButton('x', 'a'.repeat(257)), TypeError);
  assert.throws(() => richMessage('x', [[]]), TypeError);
  assert.throws(
    () => richMessage('x', [Array(9).fill(urlButton('x', 'https://e.com'))]),
    TypeError,
  );
});

test('inlineKeyboard fallback drops disabled buttons and empty rows', () => {
  const kb = inlineKeyboard(rows);
  assert.equal(kb.inline_keyboard.length, 2);
  assert.equal(kb.inline_keyboard.flat().length, 3);
});

function fakeApi({ richError = null, editError = null } = {}) {
  const calls = [];
  return {
    calls,
    async sendRichMessage(args) {
      calls.push(['sendRichMessage', args]);
      if (richError) throw richError;
      return { message_id: 1 };
    },
    async sendMessage(args) {
      calls.push(['sendMessage', args]);
      return { message_id: 2 };
    },
    async editMessageText(args) {
      calls.push(['editMessageText', args]);
      if (args.rich_message && editError) throw editError;
      return true;
    },
  };
}

const apiError = (code, description = 'Bad Request') =>
  Object.assign(new Error(description), { code, description });

test('sendRich sends rich_message with no reply_markup', async () => {
  const api = fakeApi();
  const sent = await sendRich(api, 7, 'سلام', rows);
  assert.equal(sent.message_id, 1);
  assert.equal(api.calls.length, 1);
  assert.ok(api.calls[0][1].rich_message);
  assert.equal(api.calls[0][1].reply_markup, undefined);
});

test('sendRich falls back to inline keyboard on a 400', async () => {
  const api = fakeApi({ richError: apiError(400) });
  const sent = await sendRich(api, 7, 'سلام', rows);
  assert.equal(sent.message_id, 2);
  assert.deepEqual(
    api.calls.map((c) => c[0]),
    ['sendRichMessage', 'sendMessage'],
  );
  assert.equal(api.calls[1][1].text, 'سلام');
  assert.equal(api.calls[1][1].reply_markup.inline_keyboard.flat().length, 3);
});

test('sendRich does not fall back on 401/403/429', async () => {
  for (const code of [401, 403, 429]) {
    const api = fakeApi({ richError: apiError(code) });
    await assert.rejects(() => sendRich(api, 7, 'سلام', rows));
    assert.equal(api.calls.length, 1);
  }
});

test('editRich edits with rich_message; not-modified is success', async () => {
  const api = fakeApi();
  await editRich(api, 7, 5, 'سلام', rows);
  assert.ok(api.calls[0][1].rich_message);
  assert.equal(api.calls[0][1].text, undefined);

  const same = fakeApi({
    editError: apiError(400, 'Bad Request: message is not modified'),
  });
  assert.equal(await editRich(same, 7, 5, 'سلام', rows), true);
  assert.equal(same.calls.length, 1); // no fallback churn
});

test('editRich falls back to text + inline keyboard on a 400', async () => {
  const api = fakeApi({ editError: apiError(400) });
  await editRich(api, 7, 5, 'سلام', rows);
  assert.equal(api.calls.length, 2);
  assert.equal(api.calls[1][1].text, 'سلام');
  assert.ok(api.calls[1][1].reply_markup);
});
