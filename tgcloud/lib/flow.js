// Community assistant flow, dependency-injected ({ api, store, cfg })
// so the whole submission / cleaner / anti-spam logic is testable
// under plain Node with fakes. Handlers only wire the real sdk.
//
// Role routing is strict:
//   private -> menu + submission intake
//   group   -> cleaner + anti-spam + /report (nothing else)
//   control -> owner decisions only; resolved cards are deleted
//   archive -> records only; owner messages become idea-bank entries
//   channel / other -> ignored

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
  channelPostText,
  channelPostLink,
  archiveSubmissionText,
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
  decisionKeyboard,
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

  async function notifyMember(userId, text) {
    try {
      await send(userId, text);
    } catch {
      // Member blocked the bot; nothing to do.
    }
  }

  // --- Submissions ---

  async function sendControlCard(sub) {
    const text = controlSubmissionText(sub);
    const extra = { reply_markup: decisionKeyboard(sub.id) };
    const sent = sub.photo_file_id
      ? await sendPhoto(cfg.controlId, sub.photo_file_id, text, extra)
      : await send(cfg.controlId, text, extra);
    if (sent?.message_id) {
      await store.updateSubmission(sub.id, { control_message_id: sent.message_id });
    }
    return sent;
  }

  async function createSubmission(from, kind, text, photoId) {
    const valid = validateSubmission(kind, text);
    if (!valid.ok) return { error: valid.error };
    if (!cfg.controlId || !cfg.channelId) {
      return { error: 'ربات هنوز کامل وصل نشده؛ کمی بعد دوباره تلاش کن.' };
    }
    const mine = await store.listSubmissionsByUser(from.id);
    const rate = submissionRateCheck(mine, Date.now());
    if (!rate.ok) return { error: rate.error };
    if (isDuplicatePending(mine, valid.text)) {
      return { error: 'همین متن را قبلاً فرستاده‌ای و در صف بررسی است.' };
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
      created_at: Date.now(),
      decided_at: null,
    });
    if (!sub) return { error: 'ثبت ارسال ممکن نشد؛ دوباره تلاش کن.' };
    await sendControlCard(sub);
    return { ok: true, sub };
  }

  async function decideSubmission(id, decision, controlMessageId) {
    const sub = await store.getSubmission(id);
    if (!sub) return { error: 'این مورد پیدا نشد.' };
    if (sub.status !== 'pending') return { error: 'قبلاً درباره‌اش تصمیم گرفته شده.' };

    let channelMessageId = null;
    if (decision === 'approved') {
      const text = channelPostText(sub);
      const sent = sub.photo_file_id
        ? await sendPhoto(cfg.channelId, sub.photo_file_id, text)
        : await send(cfg.channelId, text);
      channelMessageId = sent?.message_id ?? null;
    }

    await store.updateSubmission(id, {
      status: decision,
      channel_message_id: channelMessageId,
      decided_at: Date.now(),
    });
    await archive(
      archiveSubmissionText(sub, decision, channelPostLink(cfg, channelMessageId)),
    );
    await notifyMember(
      sub.user_id,
      decision === 'approved'
        ? 'منتشر شد 🎉 ساخته/سؤالت با اسم خودت در کانال Erffan Hub آمد.'
        : 'ممنون که فرستادی 🙏 این بار منتشر نشد؛ اگر خواستی، کامل‌ترش کن و دوباره بفرست.',
    );
    // Inbox-zero: the control card has done its job.
    await deleteBestEffort(cfg.controlId, controlMessageId || sub.control_message_id);
    return { ok: true };
  }

  // --- Reports ---

  async function createReport(message) {
    const target = message.reply_to_message;
    if (!target || !target.from || target.from.is_bot) {
      return { error: 'no-target' };
    }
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
    if (action === 'deleted') {
      await deleteBestEffort(report.chat_id, report.message_id);
    }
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
    if (photoId) {
      await sendPhoto(cfg.archiveId, photoId, caption);
    } else {
      await send(cfg.archiveId, caption);
    }
    await store.insertEvent({
      kind: 'idea',
      user_id: Number(message.from?.id) || null,
      username: message.from?.username || null,
      detail: truncate(text, 200) || null,
      created_at: Date.now(),
    });
    return true;
  }

  // --- Owner tools (control only) ---

  async function gatherStats() {
    const counts = await store.countSubmissionsByStatus();
    const stats = {
      channelMembers: null,
      groupMembers: null,
      users: await store.countUsers(),
      pending: counts.pending,
      approved: counts.approved,
      rejected: counts.rejected,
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

  async function showSettings(chatId) {
    const settings = await loadSettings();
    await send(chatId, settingsText(settings, settings.bannedWords), {
      reply_markup: settingsKeyboard(settings),
    });
  }

  async function handleControlCommand(message, parsed) {
    const chatId = message.chat.id;
    const { command, args } = parsed;
    if (command === '/settings') return showSettings(chatId);
    if (command === '/stats') {
      const stats = await gatherStats();
      return send(chatId, statsText(stats), { reply_markup: statsKeyboard() });
    }
    if (command === '/pending') {
      const rows = await store.listPendingSubmissions();
      return send(chatId, pendingText(rows), {
        ...(rows.length ? { reply_markup: pendingKeyboard(rows) } : {}),
      });
    }
    if (command === '/banword' || command === '/unbanword') {
      const word = args.join(' ').trim();
      if (!word) return send(chatId, `بنویس: ${command} کلمه`);
      const settings = await loadSettings();
      let words = settings.bannedWords;
      if (command === '/banword' && !words.includes(word)) words = [...words, word];
      if (command === '/unbanword') words = words.filter((w) => w !== word);
      await store.setSetting('banned_words', JSON.stringify(words));
      return showSettings(chatId);
    }
    if (command === '/idea') {
      const text = args.join(' ').trim();
      if (!text) return send(chatId, 'بنویس: /idea متن ایده');
      await saveIdea({ ...message, text, caption: '', photo: null });
      return send(chatId, 'در آرشیو ذخیره شد 💡');
    }
    if (command === '/help' || command === '/start') {
      return send(
        chatId,
        [
          'اتاق فرمان 🎛️',
          '',
          'اینجا فقط کارهایی می‌آید که تصمیم تو را لازم دارد.',
          'هر مورد بعد از تصمیم حذف می‌شود تا اینجا همیشه خالی بماند.',
          '',
          '/pending — صف بررسی',
          '/settings — تنظیمات',
          '/stats — آمار',
          '/idea متن — ذخیره ایده در آرشیو',
        ].join('\n'),
      );
    }
    return send(chatId, 'این دستور را نمی‌شناسم. /help');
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
    // Ordinary spam stays in the archive; only a repeat offender
    // earns a control-group alert (action needed).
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

  // --- Private chat: menu + intake ---

  async function showHome(chatId) {
    await send(chatId, startText(), { reply_markup: mainKeyboard() });
  }

  async function handlePrivateMessage(message) {
    const chatId = message.chat.id;
    const from = message.from || {};
    await store.trackUser(from);
    const text = messageText(message);
    const parsed = parseCommand(text);
    const pendingKey = `pending_submission:${from.id}`;

    if (parsed) {
      const { command, args } = parsed;
      if (command === '/start' || command === '/help') return showHome(chatId);
      if (command === '/rules') {
        return send(chatId, rulesText(), { reply_markup: backKeyboard() });
      }
      if (command === '/links') {
        return send(chatId, linksText(cfg), { reply_markup: backKeyboard() });
      }
      if (command === '/build' || command === '/question') {
        const kind = command === '/build' ? 'build' : 'question';
        await store.setSetting(pendingKey, kind);
        return send(chatId, submitPromptText(kind), { reply_markup: backKeyboard() });
      }
      if (command === '/cancel') {
        await store.deleteSetting(pendingKey);
        return showHome(chatId);
      }
      if (command === '/idea' && isOwner(from.id)) {
        const idea = args.join(' ').trim();
        if (!idea) return send(chatId, 'بنویس: /idea متن ایده');
        await saveIdea({ ...message, text: idea, caption: '', photo: null });
        return send(chatId, 'در آرشیو ذخیره شد 💡');
      }
      return send(chatId, 'این دستور را نمی‌شناسم.', { reply_markup: mainKeyboard() });
    }

    const pendingKind = await store.getSetting(pendingKey);
    if (pendingKind) {
      const result = await createSubmission(from, pendingKind, text, photoFileId(message));
      if (result.error) {
        return send(chatId, result.error, { reply_markup: backKeyboard() });
      }
      await store.deleteSetting(pendingKey);
      return send(
        chatId,
        'رسید ✅ بعد از بررسی، نتیجه همین‌جا بهت خبر داده می‌شود.',
        { reply_markup: mainKeyboard() },
      );
    }

    return showHome(chatId);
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
      if (parsed) await handleControlCommand(message, parsed);
      return;
    }
    if (role === 'archive') {
      if (!isOwner(from.id)) return;
      // Owner sends/forwards anything here -> tagged idea-bank entry,
      // original removed so the archive stays clean.
      if (await saveIdea(message)) {
        await deleteBestEffort(message.chat.id, message.message_id);
      }
      return;
    }
    if (role === 'group') return handleGroupMessage(message);
    if (role === 'private') return handlePrivateMessage(message);
    // channel / other groups: the bot does nothing there.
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
        await showHome(chatId);
      } else if (data === 'nav:rules') {
        await send(chatId, rulesText(), { reply_markup: backKeyboard() });
      } else if (data === 'nav:links') {
        await send(chatId, linksText(cfg), { reply_markup: backKeyboard() });
      } else if (data === 'sub:build' || data === 'sub:question') {
        const kind = data.split(':')[1];
        await store.trackUser(from);
        await store.setSetting(`pending_submission:${from.id}`, kind);
        await send(chatId, submitPromptText(kind), { reply_markup: backKeyboard() });
      } else if (role === 'control' && isOwner(from.id)) {
        if (data.startsWith('ok:') || data.startsWith('no:')) {
          const [action, id] = data.split(':');
          const result = await decideSubmission(
            Number(id),
            action === 'ok' ? 'approved' : 'rejected',
            messageId,
          );
          answer = result.error || (action === 'ok' ? 'منتشر شد ✅' : 'رد شد');
        } else if (data.startsWith('repdel:') || data.startsWith('repok:')) {
          const [action, id] = data.split(':');
          const result = await decideReport(
            Number(id),
            action === 'repdel' ? 'deleted' : 'dismissed',
            messageId,
          );
          answer = result.error || 'انجام شد ✅';
        } else if (data.startsWith('resend:')) {
          const sub = await store.getSubmission(Number(data.split(':')[1]));
          if (sub && sub.status === 'pending') {
            await sendControlCard(sub);
            answer = 'کارت دوباره آمد 🔁';
          } else {
            answer = 'این مورد دیگر در صف نیست.';
          }
        } else if (data === 'set:cleaner' || data === 'set:antispam') {
          const key = data.split(':')[1];
          const settings = await loadSettings();
          await store.setSetting(key, settings[key] ? '0' : '1');
          await showSettings(chatId);
          answer = 'ذخیره شد ✅';
        } else if (data === 'stats:archive') {
          const stats = await gatherStats();
          await archive(statsText(stats));
          answer = 'در آرشیو ثبت شد 🗄️';
        } else if (data === 'ack') {
          await deleteBestEffort(chatId, messageId);
          answer = 'بسته شد ✔️';
        }
      } else if (
        data.startsWith('ok:') ||
        data.startsWith('no:') ||
        data.startsWith('rep') ||
        data.startsWith('set:') ||
        data === 'ack'
      ) {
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
