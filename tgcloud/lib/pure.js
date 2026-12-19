// Pure helpers with no 'sdk' import, so they can be tested under
// plain Node.
//
// START-ONLY bot (v5.0.0, Erfan's decision 2026-12-19): the bot
// does ONE thing — the private-chat welcome message pointing to
// the channel Direct Messages. Everything else was deleted.

export const SITE_URL = 'https://website-erffan.erffanhub.workers.dev';

// Resolve runtime settings from the config module. Only the three
// welcome-button URLs are read; every other key in an old
// config.js is legacy and ignored. Missing/empty values fall back
// to the Erffan Hub defaults and never crash anything.
export function resolveConfig(raw = {}) {
  return {
    channelUrl: String(raw.CHANNEL_URL || 'https://t.me/erffan_hub'),
    groupUrl: String(raw.GROUP_URL || 'https://t.me/erffanhub'),
    // Optional: set SITE_URL = '' in config to hide the site button.
    siteUrl: raw.SITE_URL === undefined ? SITE_URL : String(raw.SITE_URL || ''),
  };
}

// Channel Direct Messages link for 💬 پیام به عرفان, derived from
// the configured channel URL (fallback: the Erffan Hub channel).
export function channelDmUrl(cfg) {
  const base = String(cfg?.channelUrl || 'https://t.me/erffan_hub').replace(/\/$/, '');
  if (base.includes('?direct')) return base;
  return `${base.split('?')[0]}?direct`;
}

// The one and only message this bot sends.
export function welcomeText() {
  return [
    'سلام 👋 به Erffan Hub خوش اومدی',
    '',
    'سؤال یا ساخته‌ات را از دایرکت کانال بفرست 💬',
    'اینجا فقط راهنمای رسیدن به جاهای اصلی است.',
  ].join('\n');
}
