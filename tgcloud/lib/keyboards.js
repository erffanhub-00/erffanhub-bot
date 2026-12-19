// The welcome keyboard: URL buttons only, no callbacks (v5.0.0).

import { channelDmUrl } from './pure.js';

const urlBtn = (text, url) => ({ text, url });

export function welcomeKeyboard(cfg) {
  const rows = [
    [urlBtn('💬 پیام به عرفان', channelDmUrl(cfg))],
    [urlBtn('📣 کانال Erffan Hub', cfg.channelUrl)],
    [urlBtn('👥 بحث و کمک', cfg.groupUrl)],
  ];
  if (cfg.siteUrl) rows.push([urlBtn('🌐 سایت', cfg.siteUrl)]);
  return { inline_keyboard: rows };
}
