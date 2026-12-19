import { test } from 'node:test';
import assert from 'node:assert/strict';
import { channelDmUrl, resolveConfig, welcomeText } from '../tgcloud/lib/pure.js';
import { welcomeKeyboard } from '../tgcloud/lib/keyboards.js';

test('zero/missing config falls back to Erffan Hub defaults', () => {
  for (const raw of [undefined, {}, { CHANNEL_URL: '', GROUP_URL: '', OWNER_TELEGRAM_ID: 0 }]) {
    const cfg = resolveConfig(raw);
    assert.equal(cfg.channelUrl, 'https://t.me/erffan_hub');
    assert.equal(cfg.groupUrl, 'https://t.me/erffanhub');
    assert.ok(cfg.siteUrl.startsWith('https://'));
  }
});

test('legacy keys are ignored, URLs are read', () => {
  const cfg = resolveConfig({
    CHANNEL_URL: 'https://t.me/example',
    GROUP_URL: 'https://t.me/examplegroup',
    SITE_URL: '',
    CHANNEL_ID: -1001,
    DB_GROUP_ID: -1003,
    CARD_NUMBER: 'x',
  });
  assert.deepEqual(cfg, {
    channelUrl: 'https://t.me/example',
    groupUrl: 'https://t.me/examplegroup',
    siteUrl: '',
  });
});

test('channel DM URL derives from the channel URL', () => {
  assert.equal(channelDmUrl(resolveConfig({})), 'https://t.me/erffan_hub?direct');
  assert.equal(
    channelDmUrl({ channelUrl: 'https://t.me/example/' }),
    'https://t.me/example?direct',
  );
  assert.equal(
    channelDmUrl({ channelUrl: 'https://t.me/example?direct' }),
    'https://t.me/example?direct',
  );
  assert.equal(channelDmUrl(null), 'https://t.me/erffan_hub?direct');
});

test('welcome text is the v4.1 welcome, unchanged', () => {
  assert.equal(
    welcomeText(),
    [
      'سلام 👋 به Erffan Hub خوش اومدی',
      '',
      'سؤال یا ساخته‌ات را از دایرکت کانال بفرست 💬',
      'اینجا فقط راهنمای رسیدن به جاهای اصلی است.',
    ].join('\n'),
  );
});

test('welcome keyboard: DM, channel, group, site URL buttons only', () => {
  const kb = welcomeKeyboard(resolveConfig({}));
  const flat = kb.inline_keyboard.flat();
  assert.deepEqual(
    flat.map((b) => b.text),
    ['💬 پیام به عرفان', '📣 کانال Erffan Hub', '👥 بحث و کمک', '🌐 سایت'],
  );
  assert.equal(flat[0].url, 'https://t.me/erffan_hub?direct');
  assert.deepEqual(
    flat.map((b) => b.style),
    ['primary', 'success', 'primary', 'success'],
  );
  assert.ok(flat.every((b) => b.url && !b.callback_data));
});

test('SITE_URL = "" hides the site button', () => {
  const kb = welcomeKeyboard(resolveConfig({ SITE_URL: '' }));
  assert.equal(kb.inline_keyboard.flat().length, 3);
});
