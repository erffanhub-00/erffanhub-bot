// Persian keyboards. Callback data stays short (64-byte limit):
// nav:home, nav:rules, nav:links, nav:dm, sub:build, sub:cancel,
// preview:send, preview:restart, preview:cancel, mine:refresh,
// withdraw:<id>, close:msg, bpub/bmsg/brej/ok/no/resend:<id>,
// repdel/repok:<id>, banuser:<id>, cancelreply, ack,
// dash:home, dash:pending, dash:stats, dash:settings,
// set:cleaner, set:antispam, stats:archive.
// Legacy qans/qpub/qclose buttons are handled in flow.js only to
// delete the old card with a toast — there is no question feature.

const btn = (text, callback_data) => ({ text, callback_data });

// The member's persistent bottom keyboard — attached once with the
// /start welcome and always there afterwards, so the welcome and
// menus never need resending. Taps arrive as plain text messages
// with exactly these labels. Build-only: questions go to the
// channel Direct Messages (💬 پیام به عرفان), never to this bot.
export const MENU_BUTTONS = {
  build: '🚀 فرستادن ساخته',
  mine: '📦 ساخته‌های من',
  dm: '💬 پیام به عرفان',
  rules: '📚 قوانین',
  links: '🔗 لینک‌ها',
};

export function persistentKeyboard() {
  return {
    keyboard: [
      [{ text: MENU_BUTTONS.build }],
      [{ text: MENU_BUTTONS.mine }, { text: MENU_BUTTONS.dm }],
      [{ text: MENU_BUTTONS.rules }, { text: MENU_BUTTONS.links }],
    ],
    resize_keyboard: true,
    is_persistent: true,
  };
}

// Inline back button on section screens; returns the SAME message
// to the short menu text (never the full welcome).
export function backKeyboard() {
  return { inline_keyboard: [[btn('🏠 بازگشت', 'nav:home')]] };
}

// ✖️ بستن on transient confirmations/errors and on notifications:
// deletes that message immediately so nothing lingers.
export function closeKeyboard() {
  return { inline_keyboard: [[btn('✖️ بستن', 'close:msg')]] };
}

// Channel Direct Messages: the one place for questions/chat.
export function dmKeyboard(dmUrl) {
  return {
    inline_keyboard: [
      [{ text: '💬 پیام به عرفان در دایرکت کانال', url: dmUrl }],
      [btn('🏠 بازگشت', 'nav:home')],
    ],
  };
}

// While collecting a build: only cancel.
export function promptKeyboard() {
  return { inline_keyboard: [[btn('❌ لغو', 'sub:cancel')]] };
}

// Preview gate: nothing reaches the control group before ✅.
export function previewKeyboard() {
  return {
    inline_keyboard: [
      [btn('✅ ارسال برای بررسی', 'preview:send')],
      [btn('✏️ از اول', 'preview:restart'), btn('❌ لغو', 'preview:cancel')],
    ],
  };
}

// 📦 ساخته‌های من: withdraw a pending build, refresh, back.
export function myBuildsKeyboard(rows) {
  return {
    inline_keyboard: [
      ...rows
        .filter((r) => r.status === 'pending')
        .map((r) => [btn(`🗑 پس گرفتن ساخته #${r.id}`, `withdraw:${r.id}`)]),
      [btn('🔄 تازه‌سازی', 'mine:refresh')],
      [btn('🏠 بازگشت', 'nav:home')],
    ],
  };
}

// A build is published, messaged about, or rejected.
export function buildKeyboard(id) {
  return {
    inline_keyboard: [
      [btn('✅ انتشار در کانال', `bpub:${id}`)],
      [btn('✍️ پیام به سازنده', `bmsg:${id}`), btn('❌ رد', `brej:${id}`)],
    ],
  };
}

export const cardKeyboard = (sub) => buildKeyboard(sub.id);

// Shown on the card while the owner is writing a message.
export function cancelReplyKeyboard() {
  return { inline_keyboard: [[btn('↩️ لغو و برگشت به کارت', 'cancelreply')]] };
}

// Control-group decision buttons for a member report.
export function reportKeyboard(id) {
  return {
    inline_keyboard: [
      [btn('🗑 حذف و بن', `repdel:${id}`), btn('✅ بی‌خیال', `repok:${id}`)],
    ],
  };
}

// Repeat-offender alert: ban from the public group, or dismiss.
export function repeatOffenderKeyboard(userId) {
  return {
    inline_keyboard: [
      [btn('🚫 بن از گروه', `banuser:${userId}`), btn('✅ بی‌خیال', 'ack')],
    ],
  };
}

// The one dashboard message in «اتاق فرمان» and its sub-views.
export function dashboardKeyboard() {
  return {
    inline_keyboard: [
      [btn('📥 در انتظارها', 'dash:pending')],
      [btn('📊 آمار', 'dash:stats'), btn('⚙️ تنظیمات', 'dash:settings')],
    ],
  };
}

const backToDashboard = [btn('🏠 داشبورد', 'dash:home')];

export function settingsKeyboard(settings) {
  const mark = (v) => (v ? '✅' : '⛔');
  return {
    inline_keyboard: [
      [btn(`${mark(settings.cleaner)} تمیزکننده پیام‌های سیستمی`, 'set:cleaner')],
      [btn(`${mark(settings.antispam)} ضداسپم گروه`, 'set:antispam')],
      backToDashboard,
    ],
  };
}

export function statsKeyboard() {
  return {
    inline_keyboard: [[btn('🗄️ ثبت این آمار در آرشیو', 'stats:archive')], backToDashboard],
  };
}

export function pendingKeyboard(rows) {
  return {
    inline_keyboard: [
      ...rows.map((r) => [btn(`🔁 کارت ساخته #${r.id}`, `resend:${r.id}`)]),
      backToDashboard,
    ],
  };
}
