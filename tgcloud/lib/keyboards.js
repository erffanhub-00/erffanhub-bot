// The welcome buttons: URL buttons only, no callbacks. They render
// as colored rich-message buttons inside the bubble; the classic
// inline keyboard is only the fallback form of the same rows.

import { channelDmUrl } from './pure.js';
import { inlineKeyboard, urlButton } from './rich-buttons.js';

export function welcomeRows(cfg) {
  const rows = [
    [urlButton('💬 پیام به عرفان', channelDmUrl(cfg), 'primary')],
    [urlButton('📣 کانال Erffan Hub', cfg.channelUrl, 'success')],
    [urlButton('👥 بحث و کمک', cfg.groupUrl)],
  ];
  if (cfg.siteUrl) rows.push([urlButton('🌐 سایت', cfg.siteUrl)]);
  return rows;
}

export function welcomeKeyboard(cfg) {
  return inlineKeyboard(welcomeRows(cfg));
}
