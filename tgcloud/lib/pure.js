// Pure helpers with no 'sdk' import, so they can be tested under
// plain Node. All role logic, spam rules and message texts that do
// not need the database or the Telegram API live here.
//
// The five places and their one job each:
//   channel  — official public output only
//   group    — «بحث و کمک», members talk and help
//   private  — member intake + menu (this bot's private chat)
//   control  — «اتاق فرمان» (old DB group): ACTION ONLY. Every
//              message there needs the owner's decision; when it is
//              resolved the bot deletes it (inbox-zero).
//   archive  — «آرشیو» (old receipts group): RECORD ONLY. Final
//              results and logs, no buttons, no decisions.
// Principle: control = present/action, archive = past/record.

export const SITE_URL = 'https://website-erffan.erffanhub.workers.dev';
export const GITHUB_URL = 'https://github.com/erffanhub-00';
export const GISTS_URL = 'https://gist.github.com/erffanhub-00';

// Build-only bot (v3.3.0): the question feature is gone. Members
// ask Erfan through the channel Direct Messages instead.
export const SUBMISSION_KINDS = {
  build: { label: 'ساخته', tag: '#ساخته_من', emoji: '🚀' },
};

export const LIMITS = {
  minText: 10,
  // A full Telegram text message. Long content is split across
  // messages where needed — never silently truncated in records.
  maxText: 4096,
  textMessageMax: 4096,
  captionMax: 1024,
  maxPendingPerUser: 1,
  maxPerDay: 3,
  newMemberLinkBlockMs: 24 * 60 * 60 * 1000,
  floodWindowMs: 10 * 1000,
  floodMax: 5,
  repeatWindowMs: 60 * 1000,
  repeatMax: 3,
  repeatOffenderCount: 3,
  repeatOffenderWindowMs: 24 * 60 * 60 * 1000,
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
// optional: a config.js from the old file-library bot (missing newer
// keys, still carrying CARD_NUMBER / GITHUB_USER / SOCIALS) must keep
// working — nothing new is ever required.
export function resolveConfig(raw = {}) {
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  return {
    ownerId: num(raw.OWNER_TELEGRAM_ID),
    channelId: num(raw.CHANNEL_ID),
    groupId: num(raw.GROUP_ID),
    controlId: num(raw.DB_GROUP_ID),
    archiveId: num(raw.RECEIPTS_GROUP_ID),
    channelUrl: String(raw.CHANNEL_URL || 'https://t.me/erffan_hub'),
    groupUrl: String(raw.GROUP_URL || 'https://t.me/erffanhub'),
  };
}

// Channel Direct Messages link for 💬 پیام به عرفان, derived from
// the configured channel URL (fallback: the Erffan Hub channel).
export function channelDmUrl(cfg) {
  const base = String(cfg?.channelUrl || 'https://t.me/erffan_hub').replace(/\/$/, '');
  if (base.includes('?direct')) return base;
  return `${base.split('?')[0]}?direct`;
}

// Which of the five places a chat is.
export function roleForChat(chatId, chatType, cfg) {
  const id = Number(chatId);
  if (cfg.controlId && id === cfg.controlId) return 'control';
  if (cfg.archiveId && id === cfg.archiveId) return 'archive';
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

// Accepted submission/reply media: photo, document (file), video.
// Returns { type, file_id } or null for plain text.
export function mediaOf(message) {
  if (!message) return null;
  const photo = photoFileId(message);
  if (photo) return { type: 'photo', file_id: photo };
  if (message.document?.file_id) return { type: 'document', file_id: message.document.file_id };
  if (message.video?.file_id) return { type: 'video', file_id: message.video.file_id };
  return null;
}

const UNSUPPORTED_MEDIA_FIELDS = [
  'sticker',
  'voice',
  'audio',
  'animation',
  'video_note',
  'contact',
  'location',
  'venue',
  'poll',
  'dice',
  'game',
];

export function unsupportedMediaKind(message) {
  if (!message) return null;
  for (const field of UNSUPPORTED_MEDIA_FIELDS) {
    if (message[field] !== undefined && message[field] !== null) return field;
  }
  return null;
}

export const MEDIA_LABEL_FA = { photo: 'عکس', document: 'فایل', video: 'ویدیو' };

// Split long text into Telegram-sized chunks, preferring line and
// word boundaries. Nothing is dropped: joining the chunks with the
// boundary whitespace removed at each cut reproduces the content.
export function splitText(text, max = LIMITS.textMessageMax) {
  const body = String(text ?? '');
  if (body.length <= max) return body ? [body] : [];
  const chunks = [];
  let rest = body;
  while (rest.length > max) {
    let cut = rest.lastIndexOf('\n', max);
    if (cut < max * 0.5) cut = rest.lastIndexOf(' ', max);
    if (cut < max * 0.5) cut = max;
    chunks.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

// Archive sections. Each becomes a forum topic in «آرشیو» when
// topics are available; otherwise the record lands in General with
// the section hashtag header (see flow.js archiveRecord).
export const ARCHIVE_SECTIONS = {
  builds: { name: '🚀 ساخته‌ها', tag: '#ساخته‌ها' },
  reports: { name: '🛡 گزارش‌ها', tag: '#گزارش‌ها' },
  stats: { name: '📊 آمار', tag: '#آمار' },
};

export function formatDateFa(ts) {
  const at = Number(ts);
  if (!at) return '';
  try {
    return new Date(at).toLocaleString('fa-IR', { timeZone: 'Asia/Tehran' });
  } catch {
    return new Date(at).toISOString();
  }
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

// --- Submissions ---

export function validateSubmission(kind, text) {
  if (!SUBMISSION_KINDS[kind]) return { ok: false, error: 'نوع ارسال مشخص نیست.' };
  const body = String(text ?? '').trim();
  if (body.length < LIMITS.minText) {
    return {
      ok: false,
      retry: true,
      error: `متن خیلی کوتاه است؛ دست‌کم ${LIMITS.minText} حرف بنویس تا معلوم شود چه ساخته‌ای.`,
    };
  }
  if (body.length > LIMITS.maxText) {
    return {
      ok: false,
      retry: true,
      error: `متن خیلی بلند است؛ حداکثر ${LIMITS.maxText} حرف در یک پیام جا می‌شود.`,
    };
  }
  return { ok: true, text: body };
}

export function submissionRateCheck(rows, now) {
  const at = Number(now) || Date.now();
  const list = Array.isArray(rows) ? rows : [];
  const pending = list.filter((r) => r.status === 'pending').length;
  if (pending >= LIMITS.maxPendingPerUser) {
    return {
      ok: false,
      error: 'یک ارسال در صف بررسی داری؛ اول تکلیف آن مشخص شود، بعد دوباره بفرست.',
    };
  }
  const today = list.filter((r) => at - Number(r.created_at || 0) < 24 * 60 * 60 * 1000);
  if (today.length >= LIMITS.maxPerDay) {
    return { ok: false, error: 'سقف ارسال امروزت پر شده؛ فردا دوباره تلاش کن.' };
  }
  return { ok: true };
}

export function isDuplicatePending(rows, text) {
  const body = String(text ?? '').trim();
  return (Array.isArray(rows) ? rows : []).some(
    (r) => r.status === 'pending' && String(r.text || '').trim() === body,
  );
}

// --- Texts (RTL-safe: hashtags at line ends, links on own lines) ---

export function startText() {
  return [
    'به Erffan Hub خوش اومدی 🛠️',
    '',
    'اینجا منبع همه‌چیز برای آدم‌هایی مثل ماست؛ آن‌هایی که خودشان یاد می‌گیرند و ابزار واقعی می‌سازند.',
    '',
    '🚀 ساخته‌ت را از دکمه پایین بفرست تا بعد از بررسی با اسم خودت در کانال منتشر شود.',
    '💬 سؤال یا حرفی داری؟ از دایرکت کانال به عرفان پیام بده.',
    '',
    'Learn · Build · Share',
  ].join('\n');
}

// Short menu shown when returning from a section — the full
// welcome is sent once on /start and never resent automatically.
export function shortMenuText() {
  return [
    'منوی اصلی 🏠',
    '',
    'از دکمه‌های پایین صفحه انتخاب کن:',
    '🚀 فرستادن ساخته · 📦 ساخته‌های من',
    '💬 پیام به عرفان · 📚 قوانین · 🔗 لینک‌ها',
  ].join('\n');
}

export function rulesText() {
  return [
    'قوانین کامیونیتی 📌',
    '',
    '۱. احترام به همه؛ بحث درباره ایده و کد، نه آدم‌ها.',
    '۲. اسپم و تبلیغ ممنوع؛ لینک فقط وقتی به بحث کمک کند.',
    '۳. سؤال یا حرفی داری، از دایرکت کانال به عرفان پیام بده؛ اینجا فقط ساخته فرستاده می‌شود.',
    '۴. ساخته دیگران را با اسم خودشان منتشر کن.',
    '۵. فایل و ابزار را مستقیم در کانال می‌گیری؛ از کسی پول یا اطلاعات شخصی نخواه.',
    '',
    'پیام نامناسب دیدی؟ روی همان پیام ریپلای کن و بنویس /report',
  ].join('\n');
}

export function linksText(cfg) {
  const bare = (u) => String(u).replace('https://', '');
  return [
    'از اینجا شروع کن:',
    '',
    '🌐 همه پروژه‌ها',
    bare(SITE_URL),
    '',
    '💻 گیت‌هاب',
    bare(GITHUB_URL),
    '',
    '📝 چیت‌شیت‌ها',
    bare(GISTS_URL),
    '',
    '📣 کانال',
    bare(cfg.channelUrl),
    '',
    '💬 گروه بحث و کمک',
    bare(cfg.groupUrl),
  ].join('\n');
}

export function submitPromptText() {
  return [
    'ساخته‌ت را بفرست 🚀',
    '',
    'این‌طوری بنویس:',
    'نام ساخته',
    'به چه دردی می‌خورد',
    'لینک گیت‌هاب یا دمو',
    '',
    'مثال:',
    'ابزار تست شبکه',
    'سرعت و پینگ اتصال را از ترمینال نشان می‌دهد',
    'github.com/you/net-tool',
    '',
    'متن، عکس، فایل یا ویدیو قبول است؛ توضیح را روی همان رسانه بنویس، یا اول رسانه را بفرست و بعد توضیحش را.',
    'بعدش پیش‌نمایشش را می‌بینی و فقط با تأیید تو برای بررسی می‌رود.',
  ].join('\n');
}

export function dmText() {
  return [
    'پیام به عرفان 💬',
    '',
    'سؤال، حرف یا پیشنهادی داری؟ از دایرکت کانال پیام بده؛ همان‌جا جواب می‌گیری.',
    'این ربات فقط برای فرستادن ساخته است.',
  ].join('\n');
}

// Preview: exactly the channel post, under a clear preview header.
export function previewText(draft) {
  return ['👀 پیش‌نمایش — هنوز فرستاده نشده', '', channelPostText(draft)].join('\n');
}

export const STATUS_FA = {
  pending: '⏳ در بررسی',
  published: '✅ منتشر شد',
  rejected: '❌ رد شد',
  withdrawn: '🗑 پس گرفته شد',
};

export function myBuildsText(rows, cfg) {
  if (!rows.length) {
    return [
      'ساخته‌های من 📦',
      '',
      'هنوز ساخته‌ای نفرستاده‌ای.',
      'از دکمه 🚀 فرستادن ساخته شروع کن.',
    ].join('\n');
  }
  const lines = ['ساخته‌های من 📦', ''];
  for (const r of rows) {
    lines.push(`${STATUS_FA[r.status] || r.status} — #${r.id} ${truncate(r.text, 80)}`);
    const link = r.status === 'published' ? channelPostLink(cfg, r.channel_message_id) : null;
    if (link) lines.push(link.replace('https://', ''));
  }
  if (rows.some((r) => r.status === 'pending')) {
    lines.push('', 'ساخته در بررسی را می‌توانی با دکمه زیر پس بگیری.');
  }
  return lines.join('\n');
}

export function mediaReceivedText(mediaType) {
  const label = MEDIA_LABEL_FA[mediaType] || 'رسانه';
  return [
    `${label} رسید ✅`,
    '',
    'حالا توضیحش را در پیام بعدی بنویس تا با هم ثبت شوند.',
    'برای لغو بنویس /cancel',
  ].join('\n');
}

export function unsupportedMediaText() {
  return [
    'این نوع پیام قبول نیست 🙏',
    '',
    'فقط این‌ها را می‌توانی بفرستی: متن، عکس، فایل یا ویدیو.',
    'دوباره با یکی از همین‌ها بفرست؛ هنوز در حال ارسال هستی.',
    'برای لغو بنویس /cancel',
  ].join('\n');
}

// Full text, never truncated — flow.js splits it across messages
// or into caption + continuation when Telegram limits require.
export function controlSubmissionText(sub) {
  const kind = SUBMISSION_KINDS.build;
  const media = sub.media_type || (sub.photo_file_id ? 'photo' : null);
  const lines = [
    `${kind.emoji} ${kind.label} جدید #${sub.id} — منتظر تصمیم تو`,
    '',
    sub.text,
    '',
    `از: ${authorCredit(sub)}`,
  ];
  if (media) lines.push(`همراه: ${MEDIA_LABEL_FA[media] || media}`);
  if (sub.created_at) lines.push(`تاریخ: ${formatDateFa(sub.created_at)}`);
  return lines.join('\n');
}

export function channelPostText(sub) {
  return ['🚀 ساخته یکی از اعضا', '', sub.text, '', `از: ${authorCredit(sub)}`, '', '#ساخته_من'].join(
    '\n',
  );
}

export function channelPostLink(cfg, messageId) {
  if (!messageId) return null;
  const base = String(cfg.channelUrl || '').replace(/\/$/, '');
  return base ? `${base}/${messageId}` : null;
}

export function archiveSpamText({ user, reason, text }) {
  return [
    `🧹 اسپم حذف شد — ${SPAM_REASON_FA[reason] || reason}`,
    `از: ${authorCredit(user)}`,
    `تاریخ: ${formatDateFa(Date.now())}`,
    '',
    text || '(بدون متن)',
  ].join('\n');
}

// Compact control card for a report; the full reported text is
// preserved in the archive record after the decision.
export function controlReportText(report) {
  const target = authorCredit({
    username: report.target_username,
    display_name: report.target_name,
  });
  const reporter = authorCredit({
    username: report.reporter_username,
    display_name: report.reporter_name,
  });
  return `🚨 گزارش #${report.id} از ${reporter} درباره ${target}: ${truncate(report.text || '(پیام بدون متن)', 200)}`;
}

export function archiveReportText(report, action) {
  const target = authorCredit({
    username: report.target_username,
    display_name: report.target_name,
  });
  const reporter = authorCredit({
    username: report.reporter_username,
    display_name: report.reporter_name,
  });
  return [
    action === 'deleted' ? '🗑️ پیام گزارش‌شده حذف و فرستنده بن شد' : '✔️ گزارش بررسی شد و مشکلی نداشت',
    `فرستنده پیام: ${target}`,
    `گزارش از: ${reporter}`,
    `تاریخ: ${formatDateFa(report.created_at)}`,
    '',
    report.text || '(پیام بدون متن)',
  ].join('\n');
}

export function controlRepeatOffenderText(user, count) {
  return [
    '⚠️ اسپم تکراری — نیاز به نگاه تو',
    '',
    `${authorCredit(user)} در یک روز گذشته ${count} پیام اسپم داشته.`,
    'اگر لازم است، خودت در گروه محدود یا حذفش کن.',
  ].join('\n');
}

export function ideaText(text) {
  return ['💡 ایده', '', String(text || '').trim(), '', '#ایده'].join('\n');
}

export function settingsText(settings, bannedWords) {
  const on = (v) => (v ? 'روشن ✅' : 'خاموش ⛔');
  return [
    'تنظیمات دستیار کامیونیتی ⚙️',
    '',
    `تمیزکننده پیام‌های سیستمی: ${on(settings.cleaner)}`,
    `ضداسپم گروه: ${on(settings.antispam)}`,
    '',
    `کلمه‌های ممنوع: ${bannedWords.length ? bannedWords.join('، ') : '(هیچ‌کدام)'}`,
    '',
    'برای تغییر کلمه‌ها:',
    '/banword کلمه',
    '/unbanword کلمه',
  ].join('\n');
}

export function statsText(stats) {
  const lines = ['آمار کامیونیتی 📊', ''];
  if (stats.channelMembers != null) lines.push(`اعضای کانال: ${stats.channelMembers}`);
  if (stats.groupMembers != null) lines.push(`اعضای گروه بحث و کمک: ${stats.groupMembers}`);
  lines.push(
    `کاربران ربات: ${stats.users}`,
    `در صف بررسی: ${stats.pending}`,
    `منتشرشده: ${stats.published}`,
    `ردشده: ${stats.rejected}`,
    `پس‌گرفته‌شده: ${stats.withdrawn || 0}`,
    `اسپم حذف‌شده: ${stats.spam}`,
    `گزارش‌های اعضا: ${stats.reports}`,
    `ایده‌های ذخیره‌شده: ${stats.ideas}`,
  );
  return lines.join('\n');
}

// The one dashboard message in «اتاق فرمان», edited in place.
export function dashboardText({ pendingBuilds, spamToday, reportsToday, settings }) {
  const on = (v) => (v ? 'روشن ✅' : 'خاموش ⛔');
  return [
    'اتاق فرمان 🎛️',
    '',
    `🚀 ساخته در انتظار: ${pendingBuilds}`,
    `🧹 اسپم ۲۴ ساعت گذشته: ${spamToday}`,
    `🚨 گزارش ۲۴ ساعت گذشته: ${reportsToday}`,
    '',
    `تمیزکننده: ${on(settings.cleaner)} · ضداسپم: ${on(settings.antispam)}`,
    '',
    'کارت هر مورد زیر همین پیام می‌آید؛ بعد از تصمیم حذف می‌شود.',
  ].join('\n');
}

export function pendingText(rows) {
  if (!rows.length) return 'صف بررسی خالی است ✅\nاتاق فرمان تمیز است؛ کاری برای انجام نیست.';
  const lines = ['در صف بررسی ⏳', ''];
  for (const r of rows) {
    lines.push(`🚀 ساخته از ${authorCredit(r)}: ${truncate(r.text, 80)}`);
  }
  lines.push('', 'دکمه هر مورد، کارتش را تازه می‌کند؛ کارت قبلی حذف می‌شود.');
  return lines.join('\n');
}


export function waitingReplyText(sub) {
  return [
    '✍️ پیامت به سازنده را همین‌جا بفرست',
    '',
    `🚀 ساخته از ${authorCredit(sub)}: ${truncate(sub.text, 300)}`,
    '',
    'پیام بعدی‌ات (متن، عکس، فایل یا ویدیو) خصوصی برایش فرستاده می‌شود.',
    'برای لغو: دکمه زیر یا /cancel',
  ].join('\n');
}

// Archive record per resolved build: EVERYTHING preserved — full
// text, author, date, outcome, link. The media itself is resent
// by flow.js alongside this text. No buttons, ever.
export function archiveOutcomeText(sub, outcome, extra = {}) {
  const media = sub.media_type || (sub.photo_file_id ? 'photo' : null);
  const title = outcome === 'published' ? '✅ ساخته منتشر شد #ساخته_من' : '❌ ساخته رد شد';
  const lines = [title, `از: ${authorCredit(sub)}`];
  if (sub.created_at) lines.push(`تاریخ ارسال: ${formatDateFa(sub.created_at)}`);
  lines.push(`تاریخ تصمیم: ${formatDateFa(Date.now())}`);
  if (media) lines.push(`همراه: ${MEDIA_LABEL_FA[media] || media}`);
  lines.push('', sub.text);
  if (extra.link) lines.push('', 'پست کانال:', extra.link.replace('https://', ''));
  return lines.join('\n');
}

// Withdrawn builds leave a one-line archive record.
export function withdrawnArchiveText(sub) {
  return `🗑 ساخته #${sub.id} پس گرفته شد — از: ${authorCredit(sub)} — ${formatDateFa(Date.now())}`;
}

export function makerMessageText(sub, text) {
  const lines = ['✍️ پیام عرفان درباره ساخته‌ت', '', `ساخته‌ت: ${truncate(sub.text, 400)}`];
  if (text) lines.push('', text);
  return lines.join('\n');
}

export function parseSettings(raw) {
  const get = (key) => {
    const v = raw?.[key];
    if (v === undefined || v === null) return true;
    return !(v === '0' || v === 0 || v === false || v === 'false');
  };
  return { cleaner: get('cleaner'), antispam: get('antispam') };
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

export function photoFileId(message) {
  const photos = message?.photo;
  if (!Array.isArray(photos) || photos.length === 0) return null;
  const best = [...photos].sort((a, b) => (b.file_size || 0) - (a.file_size || 0))[0];
  return best?.file_id || null;
}

export function parseCommand(text) {
  const body = String(text ?? '').trim();
  if (!body.startsWith('/')) return null;
  const parts = body.split(/\s+/);
  return { command: parts[0].split('@')[0].toLowerCase(), args: parts.slice(1) };
}
