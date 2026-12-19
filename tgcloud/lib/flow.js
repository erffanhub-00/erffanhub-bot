// All bot logic, dependency-injected ({ api, store, cfg }) so it
// can be tested with fakes. Handlers only wire the real sdk in.
//
// MINIMAL (v4.1.0): channel Direct Messages are the inbox —
// questions and builds go there, never to this bot. No control
// room, no archive, no submissions, no dashboard. The bot only:
//   private — one short welcome with URL buttons (never stacks);
//             force-join gate until channel+group member
//   group   — cleaner + anti-spam + /report in «بحث و کمک»,
//             force-join (channel membership to speak), one
//             live welcome message for new members
//   owner   — /status, toggles, and
//             report / repeat-offender alerts in his private chat

import {
  LIMITS,
  displayName,
  forceJoinNoticeText,
  groupWelcomeText,
  isAdminResult,
  isMemberResult,
  joinGateText,
  isServiceMessage,
  messageText,
  nextRecentState,
  parseBannedWords,
  parseCommand,
  parseSettings,
  reportAlertText,
  repeatOffenderText,
  roleForChat,
  spamVerdict,
  statusText,
  welcomeText,
} from './pure.js';
import {
  forceJoinKeyboard,
  groupWelcomeKeyboard,
  joinGateKeyboard,
  reportKeyboard,
  repeatOffenderKeyboard,
  welcomeKeyboard,
} from './keyboards.js';

export function createFlow({ api, store, cfg }) {
  const isOwner = (userId) => cfg.ownerId !== 0 && Number(userId) === cfg.ownerId;

  async function send(chatId, text, extra = {}) {
    if (!chatId) return null;
    try {
      return await api.sendMessage({ chat_id: chatId, text, ...extra });
    } catch {
      return null;
    }
  }

  async function deleteBestEffort(chatId, messageId) {
    if (!chatId || !messageId) return false;
    try {
      await api.deleteMessage({ chat_id: chatId, message_id: messageId });
      return true;
    } catch {
      return false; // no right / already gone — never fatal
    }
  }

  async function loadSettings() {
    const [cleaner, antispam, forcejoin, welcome, banned] = await Promise.all([
      store.getSetting('cleaner'),
      store.getSetting('antispam'),
      store.getSetting('forcejoin'),
      store.getSetting('welcome'),
      store.getSetting('banned_words'),
    ]);
    return {
      ...parseSettings({ cleaner, antispam, forcejoin, welcome }),
      bannedWords: parseBannedWords(banned),
    };
  }

  // --- Private chat: ONE pointer message per user, edited in
  // place, never stacked. ---

  async function showPointer(userId, text, replyMarkup) {
    const key = `pointer:${userId}`;
    const existingId = Number(await store.getSetting(key)) || null;
    if (existingId && typeof api.editMessageText === 'function') {
      try {
        await api.editMessageText({
          chat_id: userId,
          message_id: existingId,
          text,
          reply_markup: replyMarkup,
        });
        return existingId;
      } catch {
        // Deleted or uneditable — fall through and replace it.
      }
    }
    const sent = await send(userId, text, { reply_markup: replyMarkup });
    if (sent?.message_id) {
      if (existingId && existingId !== sent.message_id) {
        await deleteBestEffort(userId, existingId);
      }
      await store.setSetting(key, String(sent.message_id));
      return sent.message_id;
    }
    return null;
  }

  // --- Force-join membership (cached positive, fail-open) ---

  async function chatMember(chatId, userId) {
    if (!chatId || typeof api.getChatMember !== 'function') return null;
    try {
      return await api.getChatMember({ chat_id: chatId, user_id: Number(userId) });
    } catch {
      // Fail-open: an API error must never delete legit messages.
      await store.insertEvent({
        kind: 'forcejoin_error',
        user_id: Number(userId) || null,
        username: null,
        detail: String(chatId),
        created_at: Date.now(),
      });
      return null;
    }
  }

  async function isMember(chatId, userId) {
    if (!chatId) return true; // not configured — nothing to enforce
    const key = `member:${chatId}:${userId}`;
    const cachedAt = Number(await store.getSetting(key)) || 0;
    if (cachedAt && Date.now() - cachedAt < LIMITS.memberCacheTtlMs) return true;
    const member = await chatMember(chatId, userId);
    if (member === null) return true; // unknown → fail-open
    if (isMemberResult(member)) {
      await store.setSetting(key, String(Date.now()));
      return true;
    }
    // Negative is never cached: joining unlocks immediately.
    if (cachedAt && typeof store.deleteSetting === 'function') await store.deleteSetting(key);
    return false;
  }

  async function isGroupAdmin(userId) {
    const key = `admin:${cfg.groupId}:${userId}`;
    const cachedAt = Number(await store.getSetting(key)) || 0;
    if (cachedAt && Date.now() - cachedAt < LIMITS.memberCacheTtlMs) return true;
    const member = await chatMember(cfg.groupId, userId);
    if (member && isAdminResult(member)) {
      await store.setSetting(key, String(Date.now()));
      return true;
    }
    return false;
  }

  async function missingMemberships(userId) {
    const missing = [];
    if (!(await isMember(cfg.channelId, userId))) missing.push('channel');
    if (!(await isMember(cfg.groupId, userId))) missing.push('group');
    return missing;
  }

  async function showWelcome(userId) {
    const settings = await loadSettings();
    if (settings.forcejoin && !isOwner(userId)) {
      const missing = await missingMemberships(userId);
      if (missing.length) {
        return showPointer(userId, joinGateText(missing), joinGateKeyboard(cfg, missing));
      }
    }
    return showPointer(userId, welcomeText(), welcomeKeyboard(cfg));
  }

  async function showStatus(userId) {
    const settings = await loadSettings();
    return showPointer(userId, statusText(cfg, settings), undefined);
  }

  async function handlePrivateMessage(message) {
    const from = message.from || {};
    const chatId = message.chat.id;
    const parsed = parseCommand(messageText(message));

    if (isOwner(from.id) && parsed) {
      const { command, args } = parsed;
      if (command === '/status') {
        await deleteBestEffort(chatId, message.message_id);
        return showStatus(from.id);
      }
      if (['/cleaner', '/antispam', '/forcejoin', '/welcome'].includes(command)) {
        const key = command.slice(1);
        const value = String(args[0] || '').toLowerCase();
        if (value === 'on' || value === 'off') {
          await store.setSetting(key, value === 'on' ? '1' : '0');
        }
        await deleteBestEffort(chatId, message.message_id);
        return showStatus(from.id);
      }
    }

    // /start, /help, and literally anything else: the same one
    // short pointer to the channel DM. No intake state at all.
    await deleteBestEffort(chatId, message.message_id);
    return showWelcome(from.id);
  }

  // --- Bans ---

  async function banFromGroup(userId) {
    if (!cfg.groupId || typeof api.banChatMember !== 'function') return false;
    try {
      await api.banChatMember({ chat_id: cfg.groupId, user_id: Number(userId) });
      return true;
    } catch {
      return false; // no ban right — deletion still happened
    }
  }

  async function unbanFromGroup(userId) {
    if (!cfg.groupId || typeof api.unbanChatMember !== 'function') return false;
    try {
      await api.unbanChatMember({
        chat_id: cfg.groupId,
        user_id: Number(userId),
        only_if_banned: true,
      });
      return true;
    } catch {
      return false;
    }
  }

  // --- /report → compact alert in the owner's private chat ---

  async function createReport(message) {
    const target = message.reply_to_message;
    if (!target || !target.from || target.from.is_bot) return { error: 'no-target' };
    if (isOwner(target.from.id)) return { error: 'owner' };
    if (!cfg.ownerId) return { error: 'not-configured' };
    const existing = await store.findPendingReport(message.chat.id, target.message_id);
    if (existing) return { ok: true, report: existing, duplicate: true };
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
    const sent = await send(cfg.ownerId, reportAlertText(report, cfg), {
      reply_markup: reportKeyboard(report.id),
    });
    if (sent?.message_id) {
      await store.updateReport(report.id, { control_message_id: sent.message_id });
    }
    return { ok: true, report };
  }

  async function decideReport(id, action, alertMessageId) {
    const report = await store.getReport(id);
    if (!report) return { error: 'این گزارش پیدا نشد.' };
    if (report.status !== 'pending') return { error: 'قبلاً درباره‌اش تصمیم گرفته شده.' };
    if (action === 'deleted') {
      await deleteBestEffort(report.chat_id, report.message_id);
      await banFromGroup(report.target_user_id);
    }
    await store.updateReport(id, { status: action, decided_at: Date.now() });
    await deleteBestEffort(cfg.ownerId, alertMessageId || report.control_message_id);
    return { ok: true };
  }

  // --- Public group «بحث و کمک»: cleaner + anti-spam + /report ---

  async function clearForceJoinNotice(chatId, userId) {
    const key = `fjnotice:${userId}`;
    const noticeId = Number(await store.getSetting(key)) || null;
    if (!noticeId) return;
    await deleteBestEffort(chatId, noticeId);
    if (typeof store.deleteSetting === 'function') await store.deleteSetting(key);
  }

  async function handleGroupMessage(message) {
    const chatId = message.chat.id;
    const from = message.from || {};
    const settings = await loadSettings();

    if (isServiceMessage(message)) {
      const newcomers = (message.new_chat_members || []).filter((m) => !m.is_bot);
      for (const member of newcomers) {
        await store.markGroupJoined(member, Date.now());
        await store.setSetting(`member:${chatId}:${member.id}`, String(Date.now()));
        await clearForceJoinNotice(chatId, member.id);
      }
      if (settings.cleaner) await deleteBestEffort(chatId, message.message_id);
      if (settings.welcome && newcomers.length) {
        // ONE live welcome: the previous one is deleted.
        const previousId = Number(await store.getSetting('groupwelcome')) || null;
        const sent = await send(chatId, groupWelcomeText(newcomers), {
          reply_markup: groupWelcomeKeyboard(cfg),
        });
        if (sent?.message_id) {
          await store.setSetting('groupwelcome', String(sent.message_id));
          if (previousId && previousId !== sent.message_id) {
            await deleteBestEffort(chatId, previousId);
          }
        }
      }
      return;
    }

    // Force-join: speaking in the group requires channel
    // membership. Owner/admins/bots exempt; fail-open on errors.
    if (settings.forcejoin && !from.is_bot && !isOwner(from.id) && !message.sender_chat) {
      if (await isMember(cfg.channelId, from.id)) {
        await clearForceJoinNotice(chatId, from.id);
      } else if (!(await isGroupAdmin(from.id))) {
        await deleteBestEffort(chatId, message.message_id);
        const key = `fjnotice:${from.id}`;
        const existingId = Number(await store.getSetting(key)) || null;
        if (!existingId) {
          const notice = await send(chatId, forceJoinNoticeText(from), {
            reply_markup: forceJoinKeyboard(cfg),
          });
          if (notice?.message_id) await store.setSetting(key, String(notice.message_id));
        }
        return;
      }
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

    // Silent deletion, no alert per spam — only a repeat offender
    // is auto-banned and reported to the owner's private chat.
    await deleteBestEffort(chatId, message.message_id);
    await store.insertEvent({
      kind: 'spam',
      user_id: Number(from.id) || null,
      username: from.username || null,
      detail: verdict.reason,
      created_at: Date.now(),
    });
    const since = Date.now() - LIMITS.repeatOffenderWindowMs;
    const recentSpam = (await store.listEvents('spam')).filter(
      (e) => Number(e.user_id) === Number(from.id) && Number(e.created_at) >= since,
    );
    if (recentSpam.length === LIMITS.repeatOffenderCount && cfg.ownerId) {
      const banned = await banFromGroup(from.id);
      await send(
        cfg.ownerId,
        repeatOffenderText(
          { username: from.username, display_name: displayName(from) },
          recentSpam.length,
          banned,
        ),
        { reply_markup: repeatOffenderKeyboard(from.id) },
      );
    }
  }

  // --- Entry points ---

  async function handleMessage(message) {
    if (!message?.chat) return;
    const role = roleForChat(message.chat.id, message.chat.type, cfg);
    if (role === 'private') return handlePrivateMessage(message);
    if (role === 'group') return handleGroupMessage(message);
    // Channel posts and every other chat (including the old
    // control/archive groups) are ignored entirely.
  }

  async function handleCallback(query) {
    const data = String(query?.data || '');
    const from = query?.from || {};
    const chatId = query?.message?.chat?.id;
    const messageId = query?.message?.message_id;
    const answer = async (text) => {
      try {
        await api.answerCallbackQuery({ callback_query_id: query.id, text });
      } catch {
        /* toast is best-effort */
      }
    };

    const reportMatch = data.match(/^rep:(del|ok):(\d+)$/);
    const banMatch = data.match(/^ban:(undo|ok):(\d+)$/);

    if ((reportMatch || banMatch) && isOwner(from.id)) {
      if (reportMatch) {
        const result = await decideReport(
          Number(reportMatch[2]),
          reportMatch[1] === 'del' ? 'deleted' : 'dismissed',
          messageId,
        );
        return answer(result.error || 'انجام شد ✅');
      }
      if (banMatch[1] === 'undo') await unbanFromGroup(Number(banMatch[2]));
      await deleteBestEffort(chatId, messageId);
      return answer(banMatch[1] === 'undo' ? 'بن برداشته شد ↩️' : 'باشه ✅');
    }

    if (reportMatch || banMatch) return answer('این دکمه فقط برای عرفان است');

    if (data === 'join:check') {
      const missing = await missingMemberships(from.id);
      if (missing.length) {
        await showPointer(from.id, joinGateText(missing), joinGateKeyboard(cfg, missing));
        return answer(
          missing.includes('channel')
            ? 'هنوز عضو کانال نیستی 📣'
            : 'هنوز عضو گروه نیستی 👥',
        );
      }
      await showPointer(from.id, welcomeText(), welcomeKeyboard(cfg));
      return answer('عضویت تأیید شد ✅');
    }

    // Legacy buttons from removed features (build cards, dashboard,
    // questions, …) anywhere: delete the message, one toast, done.
    await deleteBestEffort(chatId, messageId);
    return answer('این بخش حذف شده');
  }

  return { handleMessage, handleCallback };
}
