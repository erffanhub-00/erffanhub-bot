// Community assistant flow, dependency-injected ({ api, store, cfg })
// so the whole logic is testable under plain Node with fakes.
// Handlers only wire the real sdk.
//
// Message discipline (v3.1.1, Erfan's core complaint was clutter):
//   private -> ONE screen message per user, edited in place for
//              menu/rules/links/prompts/status. Navigation never
//              sends a new message; the user's own command and
//              submission messages are deleted where allowed.
//              Member NOTIFICATIONS (answer, published, closed,
//              rejected, owner message) are separate standalone
//              messages — never edits of the screen; the screen
//              is then refreshed below them (old one deleted).
//   control -> one compact card per pending item; owner tools
//              share ONE message edited in place; the owner's
//              command messages are deleted; re-sending a card
//              deletes the old card first (no duplicates).
//   archive -> one compact record per resolved item, no buttons.
//   group   -> cleaner + anti-spam + /report (nothing else).
//
// Logic: a QUESTION is to be answered (privately by the owner, or
// published to «بحث و کمک» for members), never "approved". A BUILD
// is published to the channel, messaged about, or rejected.

import {
  LIMITS,
  roleForChat,
  messageText,
  isServiceMessage,
  spamVerdict,
  nextRecentState,
  validateSubmission,
  submissionRateCheck,
  isDuplicatePending,
  displayName,
  photoFileId,
  parseCommand,
  parseSettings,
  parseBannedWords,
  startText,
  rulesText,
  linksText,
  submitPromptText,
  controlSubmissionText,
  waitingReplyText,
  channelPostText,
  channelPostLink,
  groupQuestionText,
  groupPostLink,
  archiveOutcomeText,
  answerDeliveryText,
  makerMessageText,
  archiveSpamText,
  controlReportText,
  controlRepeatOffenderText,
  ideaText,
  settingsText,
  statsText,
  pendingText,
  truncate,
} from './pure.js';
import {
  mainKeyboard,
  backKeyboard,
  cardKeyboard,
  cancelReplyKeyboard,
  reportKeyboard,
  ackKeyboard,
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

  async function sendPhoto(chatId, photo, caption, extra = {}) {
    if (!chatId) return null;
    return api.sendPhoto({ chat_id: chatId, photo, caption, ...extra });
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

  // --- Single-screen private chat ---
  // The screen message id lives in settings so it survives restarts.
  async function showScreen(userId, text, keyboard = mainKeyboard()) {
    const key = `screen:${userId}`;
    const existing = Number(await store.getSetting(key)) || null;
    if (existing && (await editBestEffort(userId, existing, text, { reply_markup: keyboard }))) {
      return existing;
    }
    const sent = await send(userId, text, { reply_markup: keyboard });
    if (sent?.message_id) await store.setSetting(key, String(sent.message_id));
    return sent?.message_id ?? null;
  }

  const showHome = (userId) => showScreen(userId, startText(), mainKeyboard());

  // Member notifications are SEPARATE standalone messages (no menu
  // buttons) — they never overwrite the screen. The home screen is
  // then refreshed below the notification: old screen deleted, new
  // one sent, stored id updated, so nothing stacks or duplicates.
  async function notifyMember(userId, text) {
    try {
      await send(userId, text);
    } catch {
      return; // Member blocked the bot; nothing to do.
    }
    const key = `screen:${userId}`;
    const existing = Number(await store.getSetting(key)) || null;
    if (existing) await deleteBestEffort(userId, existing);
    const sent = await send(userId, startText(), { reply_markup: mainKeyboard() });
    if (sent?.message_id) await store.setSetting(key, String(sent.message_id));
  }

  // --- One control tool message, edited in place ---
  async function showControlTool(text, keyboard) {
    const key = 'control_tool_msg';
    const existing = Number(await store.getSetting(key)) || null;
    const extra = keyboard ? { reply_markup: keyboard } : { reply_markup: { inline_keyboard: [] } };
    if (existing && (await editBestEffort(cfg.controlId, existing, text, extra))) return existing;
    const sent = await send(cfg.controlId, text, keyboard ? extra : {});
    if (sent?.message_id) await store.setSetting(key, String(sent.message_id));
    return sent?.message_id ?? null;
  }

  async function loadSettings() {
    const [cleaner, antispam, banned] = await Promise.all([
      store.getSetting('cleaner'),
      store.getSetting('antispam'),
      store.getSetting('banned_words'),
    ]);
    return { ...parseSettings({ cleaner, antispam }), bannedWords: parseBannedWords(banned) };
  }

  // Archive = record only. Best-effort: a failed archive write never
  // blocks the decision itself.
  async function archive(text) {
    if (!cfg.archiveId) return;
    try {
      await send(cfg.archiveId, text);
    } catch {
      // Archive unreachable; the decision still stands.
    }
  }

  // --- Submissions ---

  // One card per item: re-sending replaces the old card message.
  async function sendControlCard(sub) {
    if (sub.control_message_id) {
      await deleteBestEffort(cfg.controlId, sub.control_message_id);
    }
    const text = controlSubmissionText(sub);
    const extra = { reply_markup: cardKeyboard(sub) };
    const sent = sub.photo_file_id
      ? await sendPhoto(cfg.controlId, sub.photo_file_id, text, extra)
      : await send(cfg.controlId, text, extra);
    if (sent?.message_id) {
      sub.control_message_id = sent.message_id;
      await store.updateSubmission(sub.id, { control_message_id: sent.message_id });
    }
    return sent;
  }

  async function createSubmission(from, kind, text, photoId) {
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
      photo_file_id: photoId || null,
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

  async function resolveSubmission(sub, status, patch, archiveText, notifyText) {
    await store.updateSubmission(sub.id, {
      status,
      decided_at: Date.now(),
      ...patch,
    });
    await archive(archiveText);
    if (notifyText) await notifyMember(sub.user_id, notifyText);
    // Inbox-zero: the control card has done its job.
    await deleteBestEffort(cfg.controlId, sub.control_message_id);
    return { ok: true };
  }

  async function publishBuild(sub) {
    const text = channelPostText(sub);
    const sent = sub.photo_file_id
      ? await sendPhoto(cfg.channelId, sub.photo_file_id, text)
      : await send(cfg.channelId, text);
    const messageId = sent?.message_id ?? null;
    return resolveSubmission(
      sub,
      'published',
      { channel_message_id: messageId },
      archiveOutcomeText(sub, 'published', { link: channelPostLink(cfg, messageId) }),
      'منتشر شد 🎉 ساخته‌ت با اسم خودت در کانال Erffan Hub آمد.',
    );
  }

  async function publishQuestionToGroup(sub) {
    if (!cfg.groupId) return { error: 'گروه بحث و کمک وصل نیست.' };
    const text = groupQuestionText(sub);
    const sent = sub.photo_file_id
      ? await sendPhoto(cfg.groupId, sub.photo_file_id, text)
      : await send(cfg.groupId, text);
    const messageId = sent?.message_id ?? null;
    const link = groupPostLink(cfg, messageId);
    return resolveSubmission(
      sub,
      'published',
      { channel_message_id: messageId },
      archiveOutcomeText(sub, 'published', { link }),
      link
        ? `سؤالت در گروه بحث و کمک منتشر شد 📣\nجواب‌ها را آنجا ببین:\n${link.replace('https://', '')}`
        : 'سؤالت در گروه بحث و کمک منتشر شد 📣 جواب‌ها را آنجا ببین.',
    );
  }

  // --- Owner reply capture (answer a question / message a maker) ---
  // Persisted in settings so it survives restarts and deploys.
  const AWAITING_KEY = 'awaiting_reply';

  async function getAwaiting() {
    try {
      return JSON.parse((await store.getSetting(AWAITING_KEY)) || 'null');
    } catch {
      return null;
    }
  }

  async function startReplyCapture(sub, mode) {
    await store.setSetting(
      AWAITING_KEY,
      JSON.stringify({ subId: sub.id, mode, cardMessageId: sub.control_message_id }),
    );
    // The card itself becomes the waiting state — no new message.
    // (Photo cards cannot be text-edited; they get a caption edit
    // attempt and otherwise stay, with /cancel still working.)
    const text = waitingReplyText(sub, mode);
    const extra = { reply_markup: cancelReplyKeyboard() };
    const edited = sub.photo_file_id
      ? await editCaptionBestEffort(cfg.controlId, sub.control_message_id, text, extra)
      : await editBestEffort(cfg.controlId, sub.control_message_id, text, extra);
    if (!edited) await showControlTool(text, cancelReplyKeyboard());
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

  async function cancelReplyCapture() {
    const awaiting = await getAwaiting();
    await store.deleteSetting(AWAITING_KEY);
    if (!awaiting) return false;
    const sub = await store.getSubmission(awaiting.subId);
    if (sub && sub.status === 'pending') {
      // Restore the original card in place.
      const text = controlSubmissionText(sub);
      const extra = { reply_markup: cardKeyboard(sub) };
      const edited = sub.photo_file_id
        ? await editCaptionBestEffort(cfg.controlId, sub.control_message_id, text, extra)
        : await editBestEffort(cfg.controlId, sub.control_message_id, text, extra);
      if (!edited) await sendControlCard(sub);
    }
    return true;
  }

  // Returns true when the owner's control message was captured.
  async function captureOwnerReply(message) {
    const awaiting = await getAwaiting();
    if (!awaiting) return false;
    const text = messageText(message);
    if (!text) return false;
    await store.deleteSetting(AWAITING_KEY);
    await deleteBestEffort(message.chat.id, message.message_id);
    const sub = await store.getSubmission(awaiting.subId);
    if (!sub || sub.status !== 'pending') return true;

    if (awaiting.mode === 'answer') {
      await resolveSubmission(
        sub,
        'answered',
        { answer_text: text },
        archiveOutcomeText(sub, 'answered', { answer: text }),
        answerDeliveryText(sub, text),
      );
    } else {
      // Message to the maker: the build stays pending; the card
      // returns to its decision state so publish/reject still work.
      await notifyMember(sub.user_id, makerMessageText(sub, text));
      await archive(`✍️ پیام به سازنده فرستاده شد — ${truncate(text, 300)}`);
      const cardText = controlSubmissionText(sub);
      const extra = { reply_markup: cardKeyboard(sub) };
      const edited = sub.photo_file_id
        ? await editCaptionBestEffort(cfg.controlId, sub.control_message_id, cardText, extra)
        : await editBestEffort(cfg.controlId, sub.control_message_id, cardText, extra);
      if (!edited) await sendControlCard(sub);
    }
    return true;
  }

  // --- Reports ---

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
      text: truncate(messageText(target), 800) || null,
      status: 'pending',
      control_message_id: null,
      created_at: Date.now(),
      decided_at: null,
    });
    if (!report) return { error: 'failed' };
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
    if (action === 'deleted') await deleteBestEffort(report.chat_id, report.message_id);
    await store.updateReport(id, { status: action, decided_at: Date.now() });
    await archive(
      action === 'deleted'
        ? `🗑️ پیام گزارش‌شده حذف شد — از: ${report.target_username ? '@' + report.target_username : report.target_name}\n${truncate(report.text || '', 300)}`
        : `✔️ گزارش بررسی شد و مشکلی نداشت — از: ${report.target_username ? '@' + report.target_username : report.target_name}`,
    );
    await deleteBestEffort(cfg.controlId, controlMessageId || report.control_message_id);
    return { ok: true };
  }

  // --- Idea bank (archive) ---

  async function saveIdea(message) {
    const text = messageText(message);
    const photoId = photoFileId(message);
    if (!text && !photoId) return false;
    const caption = ideaText(text || 'ایده تصویری');
    if (photoId) await sendPhoto(cfg.archiveId, photoId, caption);
    else await send(cfg.archiveId, caption);
    await store.insertEvent({
      kind: 'idea',
      user_id: Number(message.from?.id) || null,
      username: message.from?.username || null,
      detail: truncate(text, 200) || null,
      created_at: Date.now(),
    });
    return true;
  }

  // --- Owner tools (control only, one edited message) ---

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

  async function showSettings() {
    const settings = await loadSettings();
    await showControlTool(settingsText(settings, settings.bannedWords), settingsKeyboard(settings));
  }

  async function handleControlCommand(message, parsed) {
    const { command, args } = parsed;
    if (command === '/cancel') {
      const cancelled = await cancelReplyCapture();
      if (!cancelled) await showControlTool('چیزی برای لغو نیست.');
      return;
    }
    if (command === '/settings') return showSettings();
    if (command === '/stats') {
      return showControlTool(statsText(await gatherStats()), statsKeyboard());
    }
    if (command === '/pending') {
      const rows = await store.listPendingSubmissions();
      return showControlTool(pendingText(rows), rows.length ? pendingKeyboard(rows) : undefined);
    }
    if (command === '/banword' || command === '/unbanword') {
      const word = args.join(' ').trim();
      if (!word) return showControlTool(`بنویس: ${command} کلمه`);
      const settings = await loadSettings();
      let words = settings.bannedWords;
      if (command === '/banword' && !words.includes(word)) words = [...words, word];
      if (command === '/unbanword') words = words.filter((w) => w !== word);
      await store.setSetting('banned_words', JSON.stringify(words));
      return showSettings();
    }
    if (command === '/idea') {
      const text = args.join(' ').trim();
      if (!text) return showControlTool('بنویس: /idea متن ایده');
      await saveIdea({ ...message, text, caption: '', photo: null });
      return showControlTool('در آرشیو ذخیره شد 💡');
    }
    if (command === '/help' || command === '/start') {
      return showControlTool(
        [
          'اتاق فرمان 🎛️',
          '',
          'اینجا فقط کارهایی می‌آید که تصمیم تو را لازم دارد.',
          'سؤال: جواب بده، یا در بحث و کمک منتشر کن، یا ببند.',
          'ساخته: در کانال منتشر کن، به سازنده پیام بده، یا رد کن.',
          'هر مورد بعد از انجام حذف می‌شود تا اینجا خالی بماند.',
          '',
          '/pending — صف بررسی',
          '/settings — تنظیمات',
          '/stats — آمار',
          '/idea متن — ذخیره ایده در آرشیو',
          '/cancel — لغو جواب/پیام در حال نوشتن',
        ].join('\n'),
      );
    }
    return showControlTool('این دستور را نمی‌شناسم. /help');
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
    await archive(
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
      await send(
        cfg.controlId,
        controlRepeatOffenderText(
          { username: from.username, display_name: displayName(from) },
          recentSpam.length,
        ),
        { reply_markup: ackKeyboard() },
      );
    }
  }

  // --- Private chat: one screen, edited in place ---

  async function handlePrivateMessage(message) {
    const chatId = message.chat.id;
    const from = message.from || {};
    await store.trackUser(from);
    const text = messageText(message);
    const parsed = parseCommand(text);
    const pendingKey = `pending_submission:${from.id}`;
    // The user's own messages never stack up next to the screen.
    await deleteBestEffort(chatId, message.message_id);

    if (parsed) {
      const { command, args } = parsed;
      if (command === '/start' || command === '/help') {
        await store.deleteSetting(pendingKey);
        return showHome(from.id);
      }
      if (command === '/rules') return showScreen(from.id, rulesText(), backKeyboard());
      if (command === '/links') return showScreen(from.id, linksText(cfg), backKeyboard());
      if (command === '/build' || command === '/question') {
        const kind = command === '/build' ? 'build' : 'question';
        await store.setSetting(pendingKey, kind);
        return showScreen(from.id, submitPromptText(kind), backKeyboard());
      }
      if (command === '/cancel') {
        await store.deleteSetting(pendingKey);
        return showHome(from.id);
      }
      if (command === '/idea' && isOwner(from.id)) {
        const idea = args.join(' ').trim();
        if (!idea) return showScreen(from.id, 'بنویس: /idea متن ایده', backKeyboard());
        await saveIdea({ ...message, text: idea, caption: '', photo: null });
        return showScreen(from.id, 'در آرشیو ذخیره شد 💡', mainKeyboard());
      }
      return showScreen(from.id, 'این دستور را نمی‌شناسم.', mainKeyboard());
    }

    const pendingKind = await store.getSetting(pendingKey);
    if (pendingKind === 'build' || pendingKind === 'question') {
      const result = await createSubmission(from, pendingKind, text, photoFileId(message));
      if (result.error) {
        if (result.retry) {
          // Fixable input (too short/long): stay in intake, same
          // screen shows the error and the prompt again.
          return showScreen(
            from.id,
            `${result.error}\n\n${submitPromptText(pendingKind)}`,
            backKeyboard(),
          );
        }
        // Blocked (pending limit / duplicate / not configured):
        // clear intake so the next message is not trapped retrying
        // the same failing submission forever.
        await store.deleteSetting(pendingKey);
        return showScreen(from.id, result.error, mainKeyboard());
      }
      await store.deleteSetting(pendingKey);
      return showScreen(
        from.id,
        pendingKind === 'question'
          ? 'سؤالت رسید ✅ عرفان یا همین‌جا جوابت را می‌دهد، یا در گروه بحث و کمک منتشرش می‌کند تا اعضا جواب بدهند.'
          : 'ساخته‌ت رسید ✅ بعد از بررسی، نتیجه همین‌جا بهت خبر داده می‌شود.',
        mainKeyboard(),
      );
    }
    if (pendingKind) await store.deleteSetting(pendingKey); // stale state

    return showHome(from.id);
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
      // Plain owner text: an answer/message if one is awaited,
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
      if (data === 'nav:home') {
        await store.deleteSetting(`pending_submission:${from.id}`);
        await showHome(from.id);
      } else if (data === 'nav:rules') {
        await showScreen(from.id, rulesText(), backKeyboard());
      } else if (data === 'nav:links') {
        await showScreen(from.id, linksText(cfg), backKeyboard());
      } else if (data === 'sub:build' || data === 'sub:question') {
        const kind = data.split(':')[1];
        await store.trackUser(from);
        await store.setSetting(`pending_submission:${from.id}`, kind);
        // Remember this very message as the screen, then edit it.
        if (messageId) await store.setSetting(`screen:${from.id}`, String(messageId));
        await showScreen(from.id, submitPromptText(kind), backKeyboard());
      } else if (role === 'control' && isOwner(from.id)) {
        const [action, rawId] = data.split(':');
        const id = Number(rawId);
        if (['qans', 'bmsg'].includes(action)) {
          const sub = await store.getSubmission(id);
          if (!sub || sub.status !== 'pending') answer = 'این مورد دیگر در صف نیست.';
          else {
            await startReplyCapture(sub, action === 'qans' ? 'answer' : 'message');
            answer = action === 'qans' ? 'جوابت را در اتاق فرمان بنویس ✍️' : 'پیامت را در اتاق فرمان بنویس ✍️';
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
          } else if (action === 'qclose') {
            await resolveSubmission(
              sub,
              'closed',
              {},
              archiveOutcomeText(sub, 'closed'),
              'سؤالت بسته شد 🙏 اگر هنوز جواب نگرفتی، کامل‌ترش کن و دوباره بپرس.',
            );
            answer = 'بسته شد ❌';
          } else if (action === 'bpub' || action === 'ok') {
            await publishBuild(sub);
            answer = 'در کانال منتشر شد ✅';
          } else {
            // brej, or legacy no: on a question = close it.
            if (sub.kind === 'question') {
              await resolveSubmission(
                sub,
                'closed',
                {},
                archiveOutcomeText(sub, 'closed'),
                'سؤالت بسته شد 🙏 اگر هنوز جواب نگرفتی، کامل‌ترش کن و دوباره بپرس.',
              );
              answer = 'بسته شد ❌';
            } else {
              await resolveSubmission(
                sub,
                'rejected',
                {},
                archiveOutcomeText(sub, 'rejected'),
                'ممنون که فرستادی 🙏 این بار منتشر نشد؛ اگر خواستی، کامل‌ترش کن و دوباره بفرست.',
              );
              answer = 'رد شد ❌';
            }
          }
        } else if (action === 'repdel' || action === 'repok') {
          const result = await decideReport(id, action === 'repdel' ? 'deleted' : 'dismissed', messageId);
          answer = result.error || 'انجام شد ✅';
        } else if (action === 'resend') {
          const sub = await store.getSubmission(id);
          if (sub && sub.status === 'pending') {
            await sendControlCard(sub); // deletes the old card first
            answer = 'کارت تازه شد 🔁';
          } else answer = 'این مورد دیگر در صف نیست.';
        } else if (action === 'set') {
          const key = rawId;
          const settings = await loadSettings();
          await store.setSetting(key, settings[key] ? '0' : '1');
          await showSettings();
          answer = 'ذخیره شد ✅';
        } else if (data === 'stats:archive') {
          await archive(statsText(await gatherStats()));
          answer = 'در آرشیو ثبت شد 🗄️';
        } else if (data === 'ack') {
          await deleteBestEffort(chatId, messageId);
          answer = 'بسته شد ✔️';
        }
      } else if (/^(qans|qpub|qclose|bpub|bmsg|brej|ok|no|rep|set|resend|cancelreply)/.test(data) || data === 'ack') {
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
