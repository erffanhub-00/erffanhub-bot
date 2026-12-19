// Persian keyboards, minimal (v4.1.0). The welcome carries only
// URL buttons; the only callback buttons left are the owner's
// report / repeat-offender actions in his private chat:
// rep:del:<id>, rep:ok:<id>, ban:undo:<userId>, ban:ok:<userId>.
// Every other (legacy) callback is handled in flow.js by deleting
// the message with the toast «این بخش حذف شده».

import { channelDmUrl } from './pure.js';

const btn = (text, callback_data) => ({ text, callback_data });
const urlBtn = (text, url) => ({ text, url });

// The one private-chat message: pointers only, no intake.
export function welcomeKeyboard(cfg) {
  const rows = [
    [urlBtn('💬 پیام به عرفان', channelDmUrl(cfg))],
    [urlBtn('📣 کانال Erffan Hub', cfg.channelUrl)],
    [urlBtn('👥 بحث و کمک', cfg.groupUrl)],
  ];
  if (cfg.siteUrl) rows.push([urlBtn('🌐 سایت', cfg.siteUrl)]);
  return { inline_keyboard: rows };
}

// Owner decision buttons on a /report alert (his private chat).
export function reportKeyboard(id) {
  return {
    inline_keyboard: [
      [btn('🗑 حذف و بن', `rep:del:${id}`), btn('✅ بی‌خیال', `rep:ok:${id}`)],
    ],
  };
}

// Repeat-offender auto-ban alert: undo, or acknowledge.
export function repeatOffenderKeyboard(userId) {
  return {
    inline_keyboard: [
      [btn('↩️ رفع بن', `ban:undo:${userId}`), btn('✅ باشه', `ban:ok:${userId}`)],
    ],
  };
}

// Private join gate: join buttons + recheck.
export function joinGateKeyboard(cfg, missing) {
  const rows = [];
  if (missing.includes('channel')) rows.push([urlBtn('📣 عضویت در کانال', cfg.channelUrl)]);
  if (missing.includes('group')) rows.push([urlBtn('👥 عضویت در گروه', cfg.groupUrl)]);
  rows.push([btn('✅ عضو شدم', 'join:check')]);
  return { inline_keyboard: rows };
}

// Group force-join notice: straight to the channel.
export function forceJoinKeyboard(cfg) {
  return { inline_keyboard: [[urlBtn('📣 عضویت در کانال', cfg.channelUrl)]] };
}

// The one live group welcome.
export function groupWelcomeKeyboard(cfg) {
  return {
    inline_keyboard: [
      [urlBtn('💬 پیام به عرفان', channelDmUrl(cfg)), urlBtn('📣 کانال', cfg.channelUrl)],
    ],
  };
}
