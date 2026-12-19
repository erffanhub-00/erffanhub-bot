// Persian keyboards. Callback data stays short (64-byte limit):
// nav:home, nav:rules, nav:links, sub:build, sub:question,
// qans/qpub/qclose/bpub/bmsg/brej/ok/no/resend:<id>,
// repdel/repok:<id>, banuser:<id>, cancelreply, ack,
// dash:home, dash:pending, dash:stats, dash:settings,
// set:cleaner, set:antispam, stats:archive.

const btn = (text, callback_data) => ({ text, callback_data });

// The member's persistent bottom keyboard — attached once with the
// /start welcome and always there afterwards, so the welcome and
// menus never need resending. Taps arrive as plain text messages
// with exactly these labels.
export const MENU_BUTTONS = {
  build: '🚀 فرستادن ساخته',
  question: '🆘 پرسیدن سؤال',
  rules: '📚 قوانین',
  links: '🔗 لینک‌ها',
};

export function persistentKeyboard() {
  return {
    keyboard: [
      [{ text: MENU_BUTTONS.build }, { text: MENU_BUTTONS.question }],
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

// A question is to be ANSWERED first; publishing to the group is
// the alternative, closing is the exit.
export function questionKeyboard(id) {
  return {
    inline_keyboard: [
      [btn('✍️ جواب بده', `qans:${id}`)],
      [btn('📣 انتشار در بحث و کمک', `qpub:${id}`), btn('❌ بستن', `qclose:${id}`)],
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

export function cardKeyboard(sub) {
  return sub.kind === 'question' ? questionKeyboard(sub.id) : buildKeyboard(sub.id);
}

// Shown on the card while the owner is writing an answer/message.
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
      ...rows.map((r) => [
        btn(`🔁 کارت ${r.kind === 'build' ? 'ساخته' : 'سؤال'} #${r.id}`, `resend:${r.id}`),
      ]),
      backToDashboard,
    ],
  };
}
