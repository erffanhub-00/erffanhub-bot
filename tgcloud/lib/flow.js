// Community assistant flow, dependency-injected ({ api, store, cfg })
// so the whole logic is testable under plain Node with fakes.
// Handlers only wire the real sdk.
//
// Message discipline (v3.2.0 — every place has its own section,
// nothing stacks, nothing is resent or truncated):
//   private -> ONE welcome on /start with a PERSISTENT reply
//              keyboard at the bottom; it is never resent
//              automatically. Sections (rules/links/prompts) are
//              short messages edited in place; 🏠 بازگشت returns
//              the same message to a SHORT menu. Notifications
//              and confirmations are separate standalone messages
//              with no buttons and no screen refresh after them —
//              the persistent keyboard is always there.
//              Intake accepts text / photo / document / video,
//              with caption or media first + explanation after.
//   control -> ONE dashboard message (counts, toggles, buttons)
//              edited in place, never duplicated; one card per
//              pending item below it. Media cards ARE the media
//              message; long text splits into continuation
//              messages with buttons on the last part; resolving
//              deletes every part. Inbox-zero.
//   archive -> RECORD ONLY, split into forum-topic sections
//              (ساخته‌ها / سؤال‌ها / گزارش‌ها / آمار) when topics
//              are available, else General with a section hashtag
//              header. Full text + the media itself, no buttons.
//   group   -> cleaner + anti-spam + /report (nothing else).
//
// Logic: a QUESTION is to be answered (privately by the owner, or
// published to «بحث و کمک» for members), never "approved". A BUILD
// is published to the channel, messaged about, or rejected.

import {
  LIMITS,
  ARCHIVE_SECTIONS,
  roleForChat,
  messageText,
  mediaOf,
  unsupportedMediaKind,
  splitText,
  isServiceMessage,
  spamVerdict,
  nextRecentState,
  validateSubmission,
  submissionRateCheck,
  isDuplicatePending,
  displayName,
  authorCredit,
  parseCommand,
  parseSettings,
  parseBannedWords,
  startText,
  shortMenuText,
  rulesText,
  linksText,
  submitPromptText,
  mediaReceivedText,
  unsupportedMediaText,
  controlSubmissionText,
  waitingReplyText,
  channelPostText,
  channelPostLink,
  groupQuestionText,
  groupPostLink,
  archiveOutcomeText,
  archiveReportText,
  answerDeliveryText,
  makerMessageText,
  archiveSpamText,
  controlReportText,
  controlRepeatOffenderText,
  ideaText,
  dashboardText,
  settingsText,
  statsText,
  pendingText,
  truncate,
} from './pure.js';
import {
  MENU_BUTTONS,
  persistentKeyboard,
  backKeyboard,
  cardKeyboard,
  cancelReplyKeyboard,
  reportKeyboard,
  repeatOffenderKeyboard,
  dashboardKeyboard,
  settingsKeyboard,
  statsKeyboard,
  pendingKeyboard,
} from './keyboards.js';

export function createFlow({ api, store, cfg }) {
  const isOwner = (userId) =>
    !!cfg.ownerId && userId != null && String(userId) === String(cfg.ownerId);

  async function send(chatId, text, extra = {}) {
    if (!chatId) return null;
    return api.sendMessage({ chat_id: chatId, text, ...extra });
  }

  const MEDIA_METHOD = { photo: 'sendPhoto', document: 'sendDocument', video: 'sendVideo' };
  const MEDIA_FIELD = { photo: 'photo', document: 'document', video: 'video' };

  async function sendMedia(chatId, media, caption, extra = {}) {
    if (!chatId || !media) return null;
    const method = MEDIA_METHOD[media.type];
    if (!method || typeof api[method] !== 'function') {
      // Platform without this method: fall back to a text note so
      // the record is never silently lost.
      return send(chatId, caption, extra);
    }
    return api[method]({
      chat_id: chatId,
      [MEDIA_FIELD[media.type]]: media.file_id,
      caption,
      ...extra,
    });
  }

  async function deleteBestEffort(chatId, messageId) {
    if (!chatId || !messageId) return;
    try {
      await api.deleteMessage({ chat_id: chatId, message_id: messageId });
    } catch {
      // Already gone, older than 48h, or no delete right — ignore.
    }
  }

  async function editBestEffort(chatId, messageId, text, extra = {}) {
    if (!chatId || !messageId || typeof api.editMessageText !== 'function') return false;
    try {
      await api.editMessageText({ chat_id: chatId, message_id: messageId, text, ...extra });
      return true;
    } catch {
      return false; // deleted / too old / unchanged — caller re-sends
    }
  }

  async function editCaptionBestEffort(chatId, messageId, caption, extra = {}) {
    if (!chatId || !messageId || typeof api.editMessageCaption !== 'function') return false;
    try {
      await api.editMessageCaption({ chat_id: chatId, message_id: messageId, caption, ...extra });
      return true;
    } catch {
      return false;
    }
  }

  // Long text -> split messages, buttons (if any) on the last part.
  async function sendTextLong(chatId, text, extra = {}) {
    const chunks = splitText(text, LIMITS.textMessageMax);
    const ids = [];
    for (let i = 0; i < chunks.length; i++) {
      const last = i === chunks.length - 1;
      const { reply_markup, ...rest } = extra;
      const sent = await send(chatId, chunks[i], {
        ...rest,
        ...(last && reply_markup ? { reply_markup } : {}),
      });
      if (sent?.message_id) ids.push(sent.message_id);
    }
    return ids;
  }

  // Media + text of any length. Fits the 1024 caption limit -> one
  // media message. Longer -> media with header+start caption, then
  // the text follows (full text for cards/records, remainder for
  // public posts/notifications), buttons on the last part.
  async function sendMediaWithText(chatId, media, text, extra = {}, { fullContinuation = false } = {}) {
    if (!media) return sendTextLong(chatId, text, extra);
    const body = String(text ?? '');
    if (body.length <= LIMITS.captionMax) {
      const sent = await sendMedia(chatId, media, body, extra);
      return sent?.message_id ? [sent.message_id] : [];
    }
    const head = splitText(body, LIMITS.captionMax - 40)[0];
    const { reply_markup, ...rest } = extra;
    const sent = await sendMedia(chatId, media, `${head}\n… ادامه در پیام بعدی 👇`, rest);
    const ids = sent?.message_id ? [sent.message_id] : [];
    const continuation = fullContinuation ? body : body.slice(head.length).trimStart();
    ids.push(...(await sendTextLong(chatId, continuation, extra)));
    return ids;
  }

  const subMedia = (sub) =>
    sub?.media_type && sub?.media_file_id
      ? { type: sub.media_type, file_id: sub.media_file_id }
      : sub?.photo_file_id
        ? { type: 'photo', file_id: sub.photo_file_id }
        : null;

  // --- Private chat: welcome once, sections edited, keyboard stays ---

  async function showSection(userId, text, keyboard = backKeyboard()) {
    const key = `section:${userId}`;
    const existing = Number(await store.getSetting(key)) || null;
    if (existing && (await editBestEffort(userId, existing, text, { reply_markup: keyboard }))) {
      return existing;
    }
    const sent = await send(userId, text, { reply_markup: keyboard });
    if (sent?.message_id) await store.setSetting(key, String(sent.message_id));
    return sent?.message_id ?? null;
  }

  async function clearSection(userId) {
    const key = `section:${userId}`;
    const existing = Number(await store.getSetting(key)) || null;
    if (existing) await deleteBestEffort(userId, existing);
    await store.deleteSetting(key);
  }

  // The ONLY place the welcome is sent: an explicit /start. It
  // carries the persistent keyboard; nothing ever resends it.
  async function showWelcome(userId) {
    await clearSection(userId);
    await send(userId, startText(), { reply_markup: persistentKeyboard() });
  }

  // Notifications/confirmations: separate standalone messages, no
  // buttons, NO welcome or menu refresh after them.
  async function notifyMember(userId, text, media = null) {
    try {
      if (media) await sendMediaWithText(userId, media, text);
      else await sendTextLong(userId, text);
    } catch {
      // Member blocked the bot; nothing to do.
    }
  }

  // --- Archive: record only, in topic sections when available ---

  async function ensureArchiveTopic(section) {
    const key = `archive_topic:${section}`;
    const cached = Number(await store.getSetting(key)) || null;
    if (cached) return cached;
    if (typeof api.createForumTopic !== 'function') return null;
    try {
      const topic = await api.createForumTopic({
        chat_id: cfg.archiveId,
        name: ARCHIVE_SECTIONS[section].name,
      });
      const threadId = topic?.message_thread_id || topic?.result?.message_thread_id || null;
      if (threadId) await store.setSetting(key, String(threadId));
      return threadId;
    } catch {
      return null; // not a forum / no can_manage_topics — fall back
    }
  }

  // Never crashes, never loses the record: topic if possible,
  // otherwise General with a clear section hashtag header.
  async function archiveRecord(section, text, media = null, extraMedia = null) {
    if (!cfg.archiveId) return;
    const write = async (threadId, header) => {
      const extra = threadId ? { message_thread_id: threadId } : {};
      const body = header ? `${header}\n\n${text}` : text;
      if (media) await sendMediaWithText(cfg.archiveId, media, body, extra, { fullContinuation: true });
      else await sendTextLong(cfg.archiveId, body, extra);
      if (extraMedia) {
        await sendMedia(cfg.archiveId, extraMedia, extraMedia.caption || 'رسانه همراه 👆', extra);
      }
    };
    try {
      if (!section) return await write(null, null);
      const threadId = await ensureArchiveTopic(section);
      if (threadId) {
        try {
          return await write(threadId, null);
        } catch {
          // Topic deleted/closed since caching: forget it, retry
          // creating once, then fall back to General.
          await store.deleteSetting(`archive_topic:${section}`);
          const retry = await ensureArchiveTopic(section);
          if (retry && retry !== threadId) {
            try {
              return await write(retry, null);
            } catch {
              /* fall through to General */
            }
          }
        }
      }
      const s = ARCHIVE_SECTIONS[section];
      await write(null, `📂 بخش: ${s.name} ${s.tag}`);
    } catch {
      // Archive unreachable; the decision itself still stands.
    }
  }

  // --- Control dashboard: ONE message, edited in place ---

  async function loadSettings() {
    const [cleaner, antispam, banned] = await Promise.all([
      store.getSetting('cleaner'),
      store.getSetting('antispam'),
      store.getSetting('banned_words'),
    ]);
    return { ...parseSettings({ cleaner, antispam }), bannedWords: parseBannedWords(banned) };
  }

  async function dashboardId() {
    // Adopt the old single tool message so upgrading never leaves
    // two dashboard-like messages behind.
    const current = Number(await store.getSetting('control_dashboard_msg')) || null;
    if (current) return current;
    return Number(await store.getSetting('control_tool_msg')) || null;
  }

  async function showDashboardView(text, keyboard = dashboardKeyboard(), view = 'other') {
    if (!cfg.controlId) return null;
    await store.setSetting('control_dashboard_view', view);
    const existing = await dashboardId();
    if (existing && (await editBestEffort(cfg.controlId, existing, text, { reply_markup: keyboard }))) {
      await store.setSetting('control_dashboard_msg', String(existing));
      return existing;
    }
    const sent = await send(cfg.controlId, text, { reply_markup: keyboard });
    if (sent?.message_id) {
      await store.setSetting('control_dashboard_msg', String(sent.message_id));
      if (typeof api.pinChatMessage === 'function') {
        try {
          await api.pinChatMessage({
            chat_id: cfg.controlId,
            message_id: sent.message_id,
            disable_notification: true,
          });
        } catch {
          // No pin right — owner can pin it manually.
        }
      }
    }
    return sent?.message_id ?? null;
  }

  async function refreshDashboard({ create = false, forceHome = false } = {}) {
    if (!cfg.controlId) return;
    if (!create && !(await dashboardId())) return;
    const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
    const [pending, spamEvents, reports, settings] = await Promise.all([
      store.listPendingSubmissions(),
      store.listEvents('spam'),
      typeof store.listReports === 'function' ? store.listReports() : [],
      loadSettings(),
    ]);
    const view = forceHome ? 'home' : await store.getSetting('control_dashboard_view');
    if (view === 'pending') return showPendingView();
    if (view === 'stats') return showStatsView();
    if (view === 'settings') return showSettingsView();
    await showDashboardView(
      dashboardText({
        pendingQuestions: pending.filter((s) => s.kind === 'question').length,
        pendingBuilds: pending.filter((s) => s.kind === 'build').length,
        spamToday: spamEvents.filter((e) => Number(e.created_at) >= dayAgo).length,
        reportsToday: reports.filter((r) => Number(r.created_at) >= dayAgo).length,
        settings,
      }),
      dashboardKeyboard(),
      'home',
    );
  }

  async function gatherStats() {
    const counts = await store.countSubmissionsByStatus();
    const stats = {
      channelMembers: null,
      groupMembers: null,
      users: await store.countUsers(),
      pending: counts.pending || 0,
      published: counts.published || 0,
      answered: counts.answered || 0,
      rejected: counts.rejected || 0,
      closed: counts.closed || 0,
      spam: await store.countEvents('spam'),
      reports: await store.countReports(),
      ideas: await store.countEvents('idea'),
    };
    for (const [key, chatId] of [
      ['channelMembers', cfg.channelId],
      ['groupMembers', cfg.groupId],
    ]) {
      if (!chatId || typeof api.getChatMembersCount !== 'function') continue;
      try {
        stats[key] = await api.getChatMembersCount({ chat_id: chatId });
      } catch {
        stats[key] = null;
      }
    }
    return stats;
  }

  async function showSettingsView() {
    const settings = await loadSettings();
    await showDashboardView(settingsText(settings, settings.bannedWords), settingsKeyboard(settings), 'settings');
  }

  async function showPendingView() {
    const rows = await store.listPendingSubmissions();
    await showDashboardView(pendingText(rows), pendingKeyboard(rows), 'pending');
  }

  async function showStatsView() {
    await showDashboardView(statsText(await gatherStats()), statsKeyboard(), 'stats');
  }

  // --- Control cards: one item, possibly several message parts ---

  async function cardParts(sub) {
    try {
      const ids = JSON.parse((await store.getSetting(`card_msgs:${sub.id}`)) || '[]');
      if (Array.isArray(ids) && ids.length) return ids.map(Number);
    } catch {
      /* fall through to legacy single id */
    }
    return sub.control_message_id ? [Number(sub.control_message_id)] : [];
  }

  async function deleteCard(sub) {
    for (const id of await cardParts(sub)) await deleteBestEffort(cfg.controlId, id);
    await store.deleteSetting(`card_msgs:${sub.id}`);
  }

  async function sendControlCard(sub) {
    await refreshDashboard({ create: true }); // dashboard stays on top
    await deleteCard(sub); // re-sending replaces, never duplicates
    const ids = await sendMediaWithText(
      cfg.controlId,
      subMedia(sub),
      controlSubmissionText(sub),
      { reply_markup: cardKeyboard(sub) },
      { fullContinuation: true },
    );
    if (ids.length) {
      sub.control_message_id = ids[0];
      await store.updateSubmission(sub.id, { control_message_id: ids[0] });
      await store.setSetting(`card_msgs:${sub.id}`, JSON.stringify(ids));
    }
    return ids;
  }

  // --- Submissions ---

  async function createSubmission(from, kind, text, media) {
    const valid = validateSubmission(kind, text);
    if (!valid.ok) return { error: valid.error, retry: !!valid.retry };
    if (!cfg.controlId || (kind === 'build' && !cfg.channelId)) {
      return { error: 'ربات هنوز کامل وصل نشده؛ کمی بعد دوباره تلاش کن.' };
    }
    // The owner tests his own bot: rate limits never block him.
    if (!isOwner(from.id)) {
      const mine = await store.listSubmissionsByUser(from.id);
      const rate = submissionRateCheck(mine, Date.now());
      if (!rate.ok) return { error: rate.error };
      if (isDuplicatePending(mine, valid.text)) {
        return { error: 'همین متن را قبلاً فرستاده‌ای و در صف بررسی است.' };
      }
    }
    const sub = await store.insertSubmission({
      kind,
      user_id: Number(from.id),
      username: from.username || null,
      display_name: displayName(from),
      text: valid.text,
      photo_file_id: media?.type === 'photo' ? media.file_id : null,
      media_type: media?.type || null,
      media_file_id: media?.file_id || null,
      status: 'pending',
      control_message_id: null,
      channel_message_id: null,
      answer_text: null,
      created_at: Date.now(),
      decided_at: null,
    });
    if (!sub) return { error: 'ثبت ارسال ممکن نشد؛ دوباره تلاش کن.' };
    await sendControlCard(sub);
    return { ok: true, sub };
  }

  async function resolveSubmission(sub, status, patch, record) {
    await store.updateSubmission(sub.id, { status, decided_at: Date.now(), ...patch });
    await archiveRecord(
      record.section,
      record.archiveText,
      subMedia(sub),
      record.extraArchiveMedia || null,
    );
    if (record.notifyText || record.notifyMedia) {
      await notifyMember(sub.user_id, record.notifyText || '', record.notifyMedia || null);
    }
    await deleteCard(sub); // inbox-zero: every card part goes
    await refreshDashboard();
    return { ok: true };
  }

  async function publishBuild(sub) {
    const ids = await sendMediaWithText(cfg.channelId, subMedia(sub), channelPostText(sub));
    const messageId = ids[0] ?? null;
    return resolveSubmission(sub, 'published', { channel_message_id: messageId }, {
      section: 'builds',
      archiveText: archiveOutcomeText(sub, 'published', { link: channelPostLink(cfg, messageId) }),
      notifyText: 'منتشر شد 🎉 ساخته‌ت با اسم خودت در کانال Erffan Hub آمد.',
    });
  }

  async function publishQuestionToGroup(sub) {
    if (!cfg.groupId) return { error: 'گروه بحث و کمک وصل نیست.' };
    const ids = await sendMediaWithText(cfg.groupId, subMedia(sub), groupQuestionText(sub));
    const messageId = ids[0] ?? null;
    const link = groupPostLink(cfg, messageId);
    return resolveSubmission(sub, 'published', { channel_message_id: messageId }, {
      section: 'questions',
      archiveText: archiveOutcomeText(sub, 'published', { link }),
      notifyText: link
        ? `سؤالت در گروه بحث و کمک منتشر شد 📣\nجواب‌ها را آنجا ببین:\n${link.replace('https://', '')}`
        : 'سؤالت در گروه بحث و کمک منتشر شد 📣 جواب‌ها را آنجا ببین.',
    });
  }

  const closeQuestion = (sub) =>
    resolveSubmission(sub, 'closed', {}, {
      section: 'questions',
      archiveText: archiveOutcomeText(sub, 'closed'),
      notifyText: 'سؤالت بسته شد 🙏 اگر هنوز جواب نگرفتی، کامل‌ترش کن و دوباره بپرس.',
    });

  const rejectBuild = (sub) =>
    resolveSubmission(sub, 'rejected', {}, {
      section: 'builds',
      archiveText: archiveOutcomeText(sub, 'rejected'),
      notifyText: 'ممنون که فرستادی 🙏 این بار منتشر نشد؛ اگر خواستی، کامل‌ترش کن و دوباره بفرست.',
    });

  // --- Owner reply capture (answer / message maker, media allowed) ---
  // Persisted in settings so it survives restarts and deploys.
  const AWAITING_KEY = 'awaiting_reply';

  async function getAwaiting() {
    try {
      return JSON.parse((await store.getSetting(AWAITING_KEY)) || 'null');
    } catch {
      return null;
    }
  }

  async function showWaiting(sub, mode, prefix = '') {
    const parts = await cardParts(sub);
    const buttonId = parts[parts.length - 1];
    const text = prefix + waitingReplyText(sub, mode);
    const extra = { reply_markup: cancelReplyKeyboard() };
    const media = subMedia(sub);
    const edited =
      media && parts.length === 1
        ? await editCaptionBestEffort(cfg.controlId, buttonId, truncate(text, LIMITS.captionMax), extra)
        : await editBestEffort(cfg.controlId, buttonId, text, extra);
    if (!edited) await showDashboardView(text, cancelReplyKeyboard());
  }

  async function startReplyCapture(sub, mode) {
    await store.setSetting(AWAITING_KEY, JSON.stringify({ subId: sub.id, mode }));
    await showWaiting(sub, mode);
  }

  async function cancelReplyCapture() {
    const awaiting = await getAwaiting();
    await store.deleteSetting(AWAITING_KEY);
    if (!awaiting) return false;
    const sub = await store.getSubmission(awaiting.subId);
    if (sub && sub.status === 'pending') await sendControlCard(sub); // full card restored
    await refreshDashboard();
    return true;
  }

  // Returns true when the owner's control message was captured.
  async function captureOwnerReply(message) {
    const awaiting = await getAwaiting();
    if (!awaiting) return false;
    const sub = await store.getSubmission(awaiting.subId);
    const media = mediaOf(message);
    const text = messageText(message);
    await deleteBestEffort(message.chat.id, message.message_id);
    if (!sub || sub.status !== 'pending') {
      await store.deleteSetting(AWAITING_KEY);
      return true;
    }
    if (unsupportedMediaKind(message) || (!text && !media)) {
      // Keep waiting; tell the owner what is accepted.
      await showWaiting(sub, awaiting.mode, `${unsupportedMediaText()}\n\n`);
      return true;
    }
    await store.deleteSetting(AWAITING_KEY);

    if (awaiting.mode === 'answer') {
      await resolveSubmission(sub, 'answered', { answer_text: text || null }, {
        section: 'questions',
        archiveText: archiveOutcomeText(sub, 'answered', { answer: text }),
        extraArchiveMedia: media ? { ...media, caption: 'جواب عرفان 👆' } : null,
        notifyText: answerDeliveryText(sub, text),
        notifyMedia: media,
      });
    } else {
      // Message to the maker: build stays pending, card restored.
      await notifyMember(sub.user_id, makerMessageText(sub, text), media);
      await archiveRecord(
        'builds',
        [
          `✍️ پیام به سازنده فرستاده شد — به: ${authorCredit(sub)}`,
          '',
          text || '(پیام رسانه‌ای، بدون متن)',
        ].join('\n'),
        media,
      );
      await sendControlCard(sub);
    }
    return true;
  }

  // --- Reports & bans ---

  async function banFromGroup(userId) {
    if (!cfg.groupId || typeof api.banChatMember !== 'function') return false;
    try {
      await api.banChatMember({ chat_id: cfg.groupId, user_id: Number(userId) });
      return true;
    } catch {
      return false; // no ban right — deletion still happened
    }
  }

  async function createReport(message) {
    const target = message.reply_to_message;
    if (!target || !target.from || target.from.is_bot) return { error: 'no-target' };
    if (isOwner(target.from.id)) return { error: 'owner' };
    if (!cfg.controlId) return { error: 'not-configured' };
    const report = await store.insertReport({
      reporter_id: Number(message.from.id),
      reporter_username: message.from.username || null,
      reporter_name: displayName(message.from),
      target_user_id: Number(target.from.id),
      target_username: target.from.username || null,
      target_name: displayName(target.from),
      chat_id: Number(message.chat.id),
      message_id: Number(target.message_id),
      text: messageText(target) || null,
      status: 'pending',
      control_message_id: null,
      created_at: Date.now(),
      decided_at: null,
    });
    if (!report) return { error: 'failed' };
    await refreshDashboard({ create: true });
    const sent = await send(cfg.controlId, controlReportText(report), {
      reply_markup: reportKeyboard(report.id),
    });
    if (sent?.message_id) {
      await store.updateReport(report.id, { control_message_id: sent.message_id });
    }
    return { ok: true, report };
  }

  async function decideReport(id, action, controlMessageId) {
    const report = await store.getReport(id);
    if (!report) return { error: 'این گزارش پیدا نشد.' };
    if (report.status !== 'pending') return { error: 'قبلاً درباره‌اش تصمیم گرفته شده.' };
    if (action === 'deleted') {
      await deleteBestEffort(report.chat_id, report.message_id);
      await banFromGroup(report.target_user_id);
    }
    await store.updateReport(id, { status: action, decided_at: Date.now() });
    await archiveRecord('reports', archiveReportText(report, action));
    await deleteBestEffort(cfg.controlId, controlMessageId || report.control_message_id);
    await refreshDashboard();
    return { ok: true };
  }

  // --- Idea bank (archive, General, #ایده) ---

  async function saveIdea(message) {
    const text = messageText(message);
    const media = mediaOf(message);
    if (!text && !media) return false;
    await archiveRecord(null, ideaText(text || 'ایده رسانه‌ای'), media);
    await store.insertEvent({
      kind: 'idea',
      user_id: Number(message.from?.id) || null,
      username: message.from?.username || null,
      detail: truncate(text, 200) || null,
      created_at: Date.now(),
    });
    return true;
  }

  // --- Owner commands (control only, on the dashboard message) ---

  async function handleControlCommand(message, parsed) {
    const { command, args } = parsed;
    if (command === '/cancel') {
      if (!(await cancelReplyCapture())) await showDashboardView('چیزی برای لغو نیست.');
      return;
    }
    if (command === '/settings') return showSettingsView();
    if (command === '/stats') return showStatsView();
    if (command === '/pending') return showPendingView();
    if (command === '/banword' || command === '/unbanword') {
      const word = args.join(' ').trim();
      if (!word) return showDashboardView(`بنویس: ${command} کلمه`);
      const settings = await loadSettings();
      let words = settings.bannedWords;
      if (command === '/banword' && !words.includes(word)) words = [...words, word];
      if (command === '/unbanword') words = words.filter((w) => w !== word);
      await store.setSetting('banned_words', JSON.stringify(words));
      return showSettingsView();
    }
    if (command === '/idea') {
      const text = args.join(' ').trim();
      if (!text) return showDashboardView('بنویس: /idea متن ایده');
      await saveIdea({ ...message, text, caption: '', photo: null, document: null, video: null });
      return showDashboardView('در آرشیو ذخیره شد 💡');
    }
    if (command === '/help' || command === '/start') return refreshDashboard({ create: true, forceHome: true });
    return showDashboardView('این دستور را نمی‌شناسم. /help');
  }

  // --- Public group: cleaner + anti-spam + /report ---

  async function handleGroupMessage(message) {
    const chatId = message.chat.id;
    const from = message.from || {};
    const settings = await loadSettings();

    if (isServiceMessage(message)) {
      if (Array.isArray(message.new_chat_members)) {
        for (const member of message.new_chat_members) {
          if (!member.is_bot) await store.markGroupJoined(member, Date.now());
        }
      }
      if (settings.cleaner) await deleteBestEffort(chatId, message.message_id);
      return;
    }

    const parsed = parseCommand(messageText(message));
    if (parsed?.command === '/report') {
      await createReport(message);
      await deleteBestEffort(chatId, message.message_id);
      return;
    }

    if (!settings.antispam || from.is_bot || isOwner(from.id) || message.sender_chat) return;

    const user = await store.getUser(from.id);
    const stateKey = `spamstate:${from.id}`;
    let recent = { times: [], hashes: [] };
    try {
      recent = JSON.parse((await store.getSetting(stateKey)) || '{}');
    } catch {
      recent = { times: [], hashes: [] };
    }
    const text = messageText(message);
    const verdict = spamVerdict({
      text,
      joinedAt: user?.group_joined_at,
      now: Date.now(),
      bannedWords: settings.bannedWords,
      recent,
    });

    if (!verdict.spam) {
      await store.setSetting(stateKey, JSON.stringify(nextRecentState(recent, text, Date.now())));
      return;
    }

    await deleteBestEffort(chatId, message.message_id);
    await store.insertEvent({
      kind: 'spam',
      user_id: Number(from.id) || null,
      username: from.username || null,
      detail: verdict.reason,
      created_at: Date.now(),
    });
    await archiveRecord(
      'reports',
      archiveSpamText({
        user: { username: from.username, display_name: displayName(from) },
        reason: verdict.reason,
        text,
      }),
    );
    const since = Date.now() - LIMITS.repeatOffenderWindowMs;
    const recentSpam = (await store.listEvents('spam')).filter(
      (e) => Number(e.user_id) === Number(from.id) && Number(e.created_at) >= since,
    );
    if (recentSpam.length === LIMITS.repeatOffenderCount && cfg.controlId) {
      await refreshDashboard({ create: true });
      await send(
        cfg.controlId,
        controlRepeatOffenderText(
          { username: from.username, display_name: displayName(from) },
          recentSpam.length,
        ),
        { reply_markup: repeatOffenderKeyboard(from.id) },
      );
    }
  }

  // --- Private chat ---

  // Intake state: JSON { kind, media_type, media_file_id } — media
  // sent without a caption waits here for the explanation text.
  // Legacy plain 'build'/'question' strings still parse.
  async function getIntake(userId) {
    const raw = await store.getSetting(`pending_submission:${userId}`);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if (parsed && (parsed.kind === 'build' || parsed.kind === 'question')) return parsed;
    } catch {
      /* legacy plain string below */
    }
    if (raw === 'build' || raw === 'question') return { kind: raw };
    await store.deleteSetting(`pending_submission:${userId}`); // stale
    return null;
  }

  const setIntake = (userId, intake) =>
    store.setSetting(`pending_submission:${userId}`, JSON.stringify(intake));
  const clearIntake = (userId) => store.deleteSetting(`pending_submission:${userId}`);

  async function startIntake(userId, kind) {
    await setIntake(userId, { kind });
    return showSection(userId, submitPromptText(kind));
  }

  async function handlePrivateMessage(message) {
    const chatId = message.chat.id;
    const from = message.from || {};
    await store.trackUser(from);
    const text = messageText(message);
    const media = mediaOf(message);
    const parsed = parseCommand(text);
    // The member's own command/tap/submission messages never stack.
    await deleteBestEffort(chatId, message.message_id);

    // Persistent-keyboard taps arrive as plain text with the label.
    const menuAction = Object.entries(MENU_BUTTONS).find(([, label]) => label === text)?.[0];
    if (menuAction && !media) {
      await clearIntake(from.id);
      if (menuAction === 'build' || menuAction === 'question') return startIntake(from.id, menuAction);
      if (menuAction === 'rules') return showSection(from.id, rulesText());
      return showSection(from.id, linksText(cfg));
    }

    if (parsed) {
      const { command, args } = parsed;
      if (command === '/start') {
        await clearIntake(from.id);
        return showWelcome(from.id);
      }
      if (command === '/help') {
        await clearIntake(from.id);
        return showSection(from.id, shortMenuText());
      }
      if (command === '/rules') {
        await clearIntake(from.id);
        return showSection(from.id, rulesText());
      }
      if (command === '/links') {
        await clearIntake(from.id);
        return showSection(from.id, linksText(cfg));
      }
      if (command === '/build' || command === '/question') {
        return startIntake(from.id, command === '/build' ? 'build' : 'question');
      }
      if (command === '/cancel') {
        await clearIntake(from.id);
        return showSection(from.id, shortMenuText());
      }
      if (command === '/idea' && isOwner(from.id)) {
        const idea = args.join(' ').trim();
        if (!idea) return showSection(from.id, 'بنویس: /idea متن ایده');
        await saveIdea({ ...message, text: idea, caption: '', photo: null, document: null, video: null });
        return showSection(from.id, 'در آرشیو ذخیره شد 💡');
      }
      return showSection(from.id, 'این دستور را نمی‌شناسم.\n\n' + shortMenuText());
    }

    const intake = await getIntake(from.id);
    if (!intake) {
      // No intake open: point at the persistent keyboard, short.
      return showSection(from.id, shortMenuText());
    }

    if (unsupportedMediaKind(message)) {
      return showSection(from.id, unsupportedMediaText()); // intake stays open
    }

    if (media && !text) {
      // Media first, explanation next: hold it in the intake state.
      await setIntake(from.id, { kind: intake.kind, media_type: media.type, media_file_id: media.file_id });
      return showSection(from.id, mediaReceivedText(media.type));
    }

    const heldMedia =
      intake.media_type && intake.media_file_id
        ? { type: intake.media_type, file_id: intake.media_file_id }
        : null;
    const result = await createSubmission(from, intake.kind, text, media || heldMedia);
    if (result.error) {
      if (result.retry) {
        // Fixable input: stay in intake (held media kept), same
        // section shows the error and the prompt again.
        return showSection(from.id, `${result.error}\n\n${submitPromptText(intake.kind)}`);
      }
      // Blocked: clear intake so the next message is not trapped
      // retrying the same failing submission forever.
      await clearIntake(from.id);
      return showSection(from.id, result.error);
    }
    await clearIntake(from.id);
    await clearSection(from.id); // prompt done its job
    // One short separate confirmation; no welcome/menu resend.
    await notifyMember(
      from.id,
      intake.kind === 'question'
        ? 'سؤالت رسید ✅ عرفان یا همین‌جا جوابت را می‌دهد، یا در گروه بحث و کمک منتشرش می‌کند تا اعضا جواب بدهند.'
        : 'ساخته‌ت رسید ✅ بعد از بررسی، نتیجه همین‌جا بهت خبر داده می‌شود.',
    );
  }

  // --- Entry points ---

  async function handleMessage(message) {
    if (!message?.chat) return;
    const role = roleForChat(message.chat.id, message.chat.type, cfg);
    const from = message.from || {};

    if (role === 'control') {
      if (!isOwner(from.id)) return;
      await store.trackUser(from);
      const parsed = parseCommand(messageText(message));
      if (parsed) {
        await deleteBestEffort(message.chat.id, message.message_id);
        await handleControlCommand(message, parsed);
        return;
      }
      // Plain owner message: an answer/message if one is awaited,
      // otherwise ignore (control stays clean).
      await captureOwnerReply(message);
      return;
    }
    if (role === 'archive') {
      if (!isOwner(from.id)) return;
      if (await saveIdea(message)) {
        await deleteBestEffort(message.chat.id, message.message_id);
      }
      return;
    }
    if (role === 'group') return handleGroupMessage(message);
    if (role === 'private') return handlePrivateMessage(message);
  }

  async function handleCallback(query) {
    const data = String(query?.data || '');
    const from = query?.from || {};
    const chatId = query?.message?.chat?.id;
    const messageId = query?.message?.message_id;
    const role = roleForChat(chatId, query?.message?.chat?.type, cfg);
    let answer = '';

    try {
      if (data === 'nav:home' || data === 'nav:rules' || data === 'nav:links' || data === 'sub:build' || data === 'sub:question') {
        await store.trackUser(from);
        // This very message is the section screen; edit it in place.
        if (messageId) await store.setSetting(`section:${from.id}`, String(messageId));
        if (data === 'nav:home') {
          await clearIntake(from.id);
          await showSection(from.id, shortMenuText());
        } else if (data === 'nav:rules') {
          await clearIntake(from.id);
          await showSection(from.id, rulesText());
        } else if (data === 'nav:links') {
          await clearIntake(from.id);
          await showSection(from.id, linksText(cfg));
        } else {
          await startIntake(from.id, data.split(':')[1]);
        }
      } else if (role === 'control' && isOwner(from.id)) {
        const [action, rawId] = data.split(':');
        const id = Number(rawId);
        if (data === 'dash:home') {
          await refreshDashboard({ create: true, forceHome: true });
        } else if (data === 'dash:pending') {
          await showPendingView();
        } else if (data === 'dash:stats') {
          await showStatsView();
        } else if (data === 'dash:settings') {
          await showSettingsView();
        } else if (['qans', 'bmsg'].includes(action)) {
          const sub = await store.getSubmission(id);
          if (!sub || sub.status !== 'pending') answer = 'این مورد دیگر در صف نیست.';
          else {
            await startReplyCapture(sub, action === 'qans' ? 'answer' : 'message');
            answer = action === 'qans' ? 'جوابت را در اتاق فرمان بفرست ✍️' : 'پیامت را در اتاق فرمان بفرست ✍️';
          }
        } else if (action === 'cancelreply') {
          answer = (await cancelReplyCapture()) ? 'لغو شد ↩️' : 'چیزی برای لغو نیست.';
        } else if (['qpub', 'qclose', 'bpub', 'brej', 'ok', 'no'].includes(action)) {
          const sub = await store.getSubmission(id);
          if (!sub) answer = 'این مورد پیدا نشد.';
          else if (sub.status !== 'pending') answer = 'قبلاً درباره‌اش تصمیم گرفته شده.';
          else if (action === 'qpub' || (action === 'ok' && sub.kind === 'question')) {
            const r = await publishQuestionToGroup(sub);
            answer = r.error || 'در بحث و کمک منتشر شد 📣';
          } else if (action === 'qclose' || (action === 'no' && sub.kind === 'question')) {
            await closeQuestion(sub);
            answer = 'بسته شد ❌';
          } else if (action === 'bpub' || action === 'ok') {
            await publishBuild(sub);
            answer = 'در کانال منتشر شد ✅';
          } else {
            await rejectBuild(sub);
            answer = 'رد شد ❌';
          }
        } else if (action === 'repdel' || action === 'repok') {
          const result = await decideReport(id, action === 'repdel' ? 'deleted' : 'dismissed', messageId);
          answer = result.error || 'انجام شد ✅';
        } else if (action === 'banuser') {
          await banFromGroup(id);
          await archiveRecord('reports', `🚫 کاربر ${id} از گروه بحث و کمک بن شد (اسپم تکراری)`);
          await deleteBestEffort(chatId, messageId);
          await refreshDashboard();
          answer = 'بن شد 🚫';
        } else if (action === 'resend') {
          const sub = await store.getSubmission(id);
          if (sub && sub.status === 'pending') {
            await sendControlCard(sub); // deletes the old card parts first
            answer = 'کارت تازه شد 🔁';
          } else answer = 'این مورد دیگر در صف نیست.';
        } else if (action === 'set') {
          const settings = await loadSettings();
          await store.setSetting(rawId, settings[rawId] ? '0' : '1');
          await showSettingsView();
          answer = 'ذخیره شد ✅';
        } else if (data === 'stats:archive') {
          await archiveRecord('stats', statsText(await gatherStats()));
          answer = 'در آرشیو ثبت شد 🗄️';
        } else if (data === 'ack') {
          await deleteBestEffort(chatId, messageId);
          answer = 'بسته شد ✔️';
        }
      } else if (/^(qans|qpub|qclose|bpub|bmsg|brej|ok|no|rep|set|resend|cancelreply|dash|banuser)/.test(data) || data === 'ack') {
        answer = 'این دکمه فقط برای صاحب کامیونیتی است.';
      }
    } catch (err) {
      answer = 'خطایی رخ داد؛ دوباره تلاش کن.';
    }

    try {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        ...(answer ? { text: answer } : {}),
      });
    } catch {
      // Callback already answered/expired.
    }
  }

  return { handleMessage, handleCallback, isOwner };
}
