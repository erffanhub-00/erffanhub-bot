// Pure helpers with no 'sdk' import, so they can be tested under
// plain Node.
//
// MINIMAL bot (v4.1.0, Erfan's decision 2026-12-19): the bot does
// LESS. Questions and builds go to the channel Direct Messages —
// the bot is not an inbox, has no control room, no archive, no
// submissions. It only does what channel DM cannot:
//   private — one short welcome pointing to the channel DM
//   group   — «بحث و کمک» guard: cleaner + anti-spam + /report
//   owner   — /status and two toggles, alerts in his private chat

export const SITE_URL = 'https://website-erffan.erffanhub.workers.dev';

export const LIMITS = {
  newMemberLinkBlockMs: 24 * 60 * 60 * 1000,
  floodWindowMs: 10 * 1000,
  floodMax: 5,
  repeatWindowMs: 60 * 1000,
  repeatMax: 3,
  repeatOffenderCount: 3,
  repeatOffenderWindowMs: 24 * 60 * 60 * 1000,
  memberCacheTtlMs: 10 * 60 * 1000,
};

export const DEFAULT_BANNED_WORDS = [
  'کازینو',
  'شرط‌بندی',
  'شرط بندی',
  'casino',
  'betting',
  'free money',
  'درآمد تضمینی',
];

// Resolve runtime settings from the config module. Every value is
// optional: an old config.js (still carrying DB_GROUP_ID /
// RECEIPTS_GROUP_ID / CARD_NUMBER from removed features) must keep
// working, and zero/missing ids never crash anything. The old
// control/archive group ids are simply not read anymore.
export function resolveConfig(raw = {}) {
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  return {
    ownerId: num(raw.OWNER_TELEGRAM_ID),
    channelId: num(raw.CHANNEL_ID),
    groupId: num(raw.GROUP_ID),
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

// Which place a chat is. Old control/archive groups are 'other'
// now — the bot ignores them entirely.
export function roleForChat(chatId, chatType, cfg) {
  const id = Number(chatId);
  if (cfg.groupId && id === cfg.groupId) return 'group';
  if (cfg.channelId && id === cfg.channelId) return 'channel';
  if (chatType === 'private') return 'private';
  return 'other';
}

export function truncate(text, max) {
  const s = String(text ?? '');
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

export function displayName(from) {
  if (!from) return 'عضو کامیونیتی';
  const name = [from.first_name, from.last_name].filter(Boolean).join(' ').trim();
  return name || (from.username ? `@${from.username}` : 'عضو کامیونیتی');
}

export function authorCredit(user) {
  if (user?.username) return `@${String(user.username).replace(/^@/, '')}`;
  return user?.display_name || displayName(user);
}

// --- Service messages (the group cleaner) ---

const SERVICE_FIELDS = [
  'new_chat_members',
  'left_chat_member',
  'new_chat_title',
  'new_chat_photo',
  'delete_chat_photo',
  'group_chat_created',
  'supergroup_chat_created',
  'channel_chat_created',
  'pinned_message',
  'message_auto_delete_timer_changed',
  'migrate_to_chat_id',
  'migrate_from_chat_id',
  'video_chat_started',
  'video_chat_ended',
  'video_chat_participants_invited',
  'video_chat_scheduled',
  'forum_topic_created',
  'forum_topic_edited',
  'forum_topic_closed',
  'forum_topic_reopened',
  'general_forum_topic_hidden',
  'general_forum_topic_unhidden',
  'giveaway_created',
  'boost_added',
  'chat_background_set',
  'proximity_alert_triggered',
];

export function serviceKind(message) {
  if (!message || typeof message !== 'object') return null;
  for (const field of SERVICE_FIELDS) {
    if (message[field] !== undefined && message[field] !== null) return field;
  }
  return null;
}

export function isServiceMessage(message) {
  return serviceKind(message) !== null;
}

// --- Anti-spam ---

const LINK_RE =
  /(https?:\/\/|www\.|t\.me\/|telegram\.me\/|\b[a-z0-9-]+\.(com|net|org|io|ir|xyz|top|site|online|shop|link|me|app|dev)\b)/i;

export function containsLink(text) {
  return LINK_RE.test(String(text ?? ''));
}

export function messageText(message) {
  return String(message?.text || message?.caption || '').trim();
}

export function findBannedWord(text, bannedWords) {
  const hay = String(text ?? '').toLowerCase();
  if (!hay) return null;
  for (const word of Array.isArray(bannedWords) ? bannedWords : []) {
    const w = String(word || '').trim().toLowerCase();
    if (w && hay.includes(w)) return w;
  }
  return null;
}

export function textHash(text) {
  const s = String(text ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

// Decide whether a public-group message is spam. Normal discussion
// is never punished: links are only blocked for members in their
// first day, and only clear flood/repeat counts.
export function spamVerdict({ text, joinedAt, now, bannedWords, recent }) {
  const at = Number(now) || Date.now();
  if (findBannedWord(text, bannedWords)) return { spam: true, reason: 'banned' };
  const joined = Number(joinedAt) || 0;
  if (joined && at - joined < LIMITS.newMemberLinkBlockMs && containsLink(text)) {
    return { spam: true, reason: 'new-member-link' };
  }
  const times = (recent?.times || []).filter((t) => at - t < LIMITS.floodWindowMs);
  if (times.length >= LIMITS.floodMax) return { spam: true, reason: 'flood' };
  const hash = textHash(text);
  const repeats = (recent?.hashes || []).filter(
    (r) => r.hash === hash && at - r.at < LIMITS.repeatWindowMs,
  );
  if (text && repeats.length >= LIMITS.repeatMax - 1) {
    return { spam: true, reason: 'repeat' };
  }
  return { spam: false, reason: null };
}

export function nextRecentState(recent, text, now) {
  const at = Number(now) || Date.now();
  const times = [...(recent?.times || []), at]
    .filter((t) => at - t < LIMITS.repeatWindowMs)
    .slice(-20);
  const hashes = [...(recent?.hashes || []), { hash: textHash(text), at }]
    .filter((r) => at - r.at < LIMITS.repeatWindowMs)
    .slice(-20);
  return { times, hashes };
}

export const SPAM_REASON_FA = {
  banned: 'کلمه ممنوع',
  'new-member-link': 'لینک از عضو تازه',
  flood: 'ارسال پشت سر هم',
  repeat: 'پیام تکراری',
};

// --- Texts (Persian, RTL-safe: links on their own lines) ---

// The one private-chat message. Everything else happens in the
// channel Direct Messages.
export function welcomeText() {
  return [
    'سلام 👋 به Erffan Hub خوش اومدی',
    '',
    'سؤال یا ساخته‌ات را از دایرکت کانال بفرست 💬',
    'اینجا فقط راهنمای رسیدن به جاهای اصلی است.',
  ].join('\n');
}

// Link to a message in the public group (for report alerts).
export function groupMessageLink(cfg, messageId) {
  if (!messageId) return null;
  const base = String(cfg?.groupUrl || '').replace(/\/$/, '');
  return base ? `${base}/${messageId}` : null;
}

// Compact /report alert for the owner's private chat.
export function reportAlertText(report, cfg) {
  const target = authorCredit({
    username: report.target_username,
    display_name: report.target_name,
  });
  const reporter = authorCredit({
    username: report.reporter_username,
    display_name: report.reporter_name,
  });
  const lines = [
    `🚨 گزارش از ${reporter} درباره ${target}`,
    '',
    truncate(report.text || '(پیام بدون متن)', 300),
  ];
  const link = groupMessageLink(cfg, report.message_id);
  if (link) lines.push('', 'پیام در گروه:', link.replace('https://', ''));
  return lines.join('\n');
}

// Repeat-offender alert: the bot already auto-banned; the owner
// can undo with one tap.
export function repeatOffenderText(user, count, banned) {
  return [
    banned ? '🚫 اسپم تکراری — خودکار بن شد' : '⚠️ اسپم تکراری — بن نشد (حق بن ندارم؟)',
    '',
    `${authorCredit(user)} در یک روز گذشته ${count} پیام اسپم داشته.`,
  ].join('\n');
}

// --- Force-join membership ---

// getChatMember result → is this user actually in the chat?
export function isMemberResult(member) {
  if (!member) return false;
  if (['creator', 'administrator', 'member'].includes(member.status)) return true;
  return member.status === 'restricted' && member.is_member === true;
}

export function isAdminResult(member) {
  return member?.status === 'creator' || member?.status === 'administrator';
}

export function mention(user) {
  return user?.username ? `@${String(user.username).replace(/^@/, '')}` : displayName(user);
}

// Group notice when a non-channel-member tries to speak. One per
// user, deleted once they join — never spammed.
export function forceJoinNoticeText(user) {
  return `${mention(user)} برای پیام دادن اول عضو کانال شو 📣`;
}

// Private /start gate while membership is missing.
export function joinGateText(missing) {
  const where = missing
    .map((m) => (m === 'channel' ? 'کانال Erffan Hub' : 'گروه بحث و کمک'))
    .join(' و ');
  return [
    'سلام 👋 به Erffan Hub خوش اومدی',
    '',
    `برای پیام دادن در گروه، عضویت در ${where} اجباری است.`,
    'عضو شو و بعد ✅ عضو شدم را بزن.',
  ].join('\n');
}

// The ONE live group welcome (previous one is deleted).
export function groupWelcomeText(users) {
  const names = (Array.isArray(users) ? users : [users]).map(mention).join('، ');
  return [
    `${names} خوش اومدی 👋`,
    '',
    'اینجا «بحث و کمک» است؛ درباره ساخته‌ها و ابزارها حرف می‌زنیم.',
    'سؤال یا ساخته‌ات را از دایرکت کانال بفرست 💬',
    'قانون کوتاه: اسپم و تبلیغ ممنوع، احترام واجب.',
  ].join('\n');
}

// Owner /status: one short message, nothing more.
export function statusText(cfg, settings) {
  const on = (v) => (v ? 'روشن ✅' : 'خاموش ⛔');
  const set = (v) => (v ? 'تنظیم شده ✅' : 'تنظیم نشده ⚠️');
  return [
    'وضعیت ربات 🛠️',
    '',
    `تمیزکننده پیام‌های سیستمی: ${on(settings.cleaner)}`,
    `ضداسپم گروه: ${on(settings.antispam)}`,
    `عضویت اجباری کانال: ${on(settings.forcejoin)}`,
    `خوشامد گروه: ${on(settings.welcome)}`,
    `گروه بحث و کمک: ${set(cfg.groupId)}`,
    `کانال: ${set(cfg.channelId)}`,
    '',
    '/cleaner on|off',
    '/antispam on|off',
    '/forcejoin on|off',
    '/welcome on|off',
  ].join('\n');
}

export function parseSettings(raw) {
  const get = (key) => {
    const v = raw?.[key];
    if (v === undefined || v === null) return true;
    return !(v === '0' || v === 0 || v === false || v === 'false');
  };
  return { cleaner: get('cleaner'), antispam: get('antispam'), forcejoin: get('forcejoin'), welcome: get('welcome') };
}

export function parseBannedWords(raw) {
  if (raw === undefined || raw === null || raw === '') return [...DEFAULT_BANNED_WORDS];
  try {
    const list = JSON.parse(raw);
    if (Array.isArray(list)) return list.map((w) => String(w)).filter(Boolean);
  } catch {
    // fall through to comma split
  }
  return String(raw)
    .split(',')
    .map((w) => w.trim())
    .filter(Boolean);
}

export function buildUserRow(from, existing, nowMs) {
  const now = Number(nowMs) || Date.now();
  const base = existing || {};
  return {
    user_id: from?.id ?? base.user_id,
    username: from?.username ?? base.username ?? null,
    first_name: from?.first_name ?? base.first_name ?? null,
    last_name: from?.last_name ?? base.last_name ?? null,
    language_code: from?.language_code ?? base.language_code ?? null,
    is_premium: from?.is_premium ? 1 : 0,
    group_joined_at: base.group_joined_at ?? null,
    first_seen: base.first_seen ?? now,
    last_seen: now,
  };
}

export function parseCommand(text) {
  const body = String(text ?? '').trim();
  if (!body.startsWith('/')) return null;
  const parts = body.split(/\s+/);
  return { command: parts[0].split('@')[0].toLowerCase(), args: parts.slice(1) };
}
