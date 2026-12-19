// Persian inline keyboards. Callback data stays short (64-byte
// limit): sub:build, sub:question, nav:rules, nav:links, nav:home,
// ok:<id>, no:<id>, resend:<id>, repdel:<id>, repok:<id>,
// set:cleaner, set:antispam, stats:archive, ack.

const btn = (text, callback_data) => ({ text, callback_data });

export function mainKeyboard() {
  return {
    inline_keyboard: [
      [btn('🚀 فرستادن ساخته‌م', 'sub:build'), btn('🆘 پرسیدن سؤال', 'sub:question')],
      [btn('📌 قوانین', 'nav:rules'), btn('🔗 لینک‌ها', 'nav:links')],
    ],
  };
}

export function backKeyboard() {
  return { inline_keyboard: [[btn('🏠 منوی اصلی', 'nav:home')]] };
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
      [btn('🗑️ حذف پیام گزارش‌شده', `repdel:${id}`), btn('✔️ مشکلی نیست', `repok:${id}`)],
    ],
  };
}

// Acknowledge button for control alerts (repeat offender): tapping
// it deletes the alert, returning the control group to inbox-zero.
export function ackKeyboard() {
  return { inline_keyboard: [[btn('✔️ فهمیدم', 'ack')]] };
}

export function settingsKeyboard(settings) {
  const mark = (v) => (v ? '✅' : '⛔');
  return {
    inline_keyboard: [
      [btn(`${mark(settings.cleaner)} تمیزکننده پیام‌های سیستمی`, 'set:cleaner')],
      [btn(`${mark(settings.antispam)} ضداسپم گروه`, 'set:antispam')],
    ],
  };
}

export function statsKeyboard() {
  return {
    inline_keyboard: [[btn('🗄️ ثبت این آمار در آرشیو', 'stats:archive')]],
  };
}

export function pendingKeyboard(rows) {
  return {
    inline_keyboard: rows.map((r) => [
      btn(`🔁 کارت ${r.kind === 'build' ? 'ساخته' : 'سؤال'} #${r.id}`, `resend:${r.id}`),
    ]),
  };
}
