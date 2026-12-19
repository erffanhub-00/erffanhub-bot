// All bot logic, dependency-injected ({ api, store, cfg }) so it
// can be tested with fakes. Handlers only wire the real sdk in.
//
// START-ONLY (v5.0.0): /start, /help, or any private message →
// ONE welcome message with URL buttons, edited/replaced in place
// so it never stacks. Group/channel messages are ignored
// completely. Legacy callback buttons just get a toast and their
// message deleted. Nothing else exists.

import { welcomeText } from './pure.js';
import { welcomeKeyboard } from './keyboards.js';

export function createFlow({ api, store, cfg }) {
  async function deleteBestEffort(chatId, messageId) {
    if (!chatId || !messageId) return;
    try {
      await api.deleteMessage({ chat_id: chatId, message_id: messageId });
    } catch {
      // No right / already gone — never fatal.
    }
  }

  // One live welcome per user: edit it in place when possible,
  // otherwise replace it and delete the old one.
  async function showWelcome(userId) {
    const text = welcomeText();
    const replyMarkup = welcomeKeyboard(cfg);
    const key = `pointer:${userId}`;
    let existingId = null;
    try {
      existingId = Number(await store.getSetting(key)) || null;
    } catch {
      // Storage hiccup must not block the welcome.
    }
    if (existingId && typeof api.editMessageText === 'function') {
      try {
        await api.editMessageText({
          chat_id: userId,
          message_id: existingId,
          text,
          reply_markup: replyMarkup,
        });
        return;
      } catch {
        // Deleted or uneditable — fall through and replace it.
      }
    }
    let sent = null;
    try {
      sent = await api.sendMessage({ chat_id: userId, text, reply_markup: replyMarkup });
    } catch {
      return;
    }
    if (sent?.message_id) {
      if (existingId && existingId !== sent.message_id) {
        await deleteBestEffort(userId, existingId);
      }
      try {
        await store.setSetting(key, String(sent.message_id));
      } catch {
        // Next time it simply sends a fresh one.
      }
    }
  }

  async function handleMessage(message) {
    if (message?.chat?.type !== 'private') return; // groups/channels: ignore
    const userId = message.chat.id;
    await deleteBestEffort(userId, message.message_id);
    await showWelcome(userId);
  }

  // No live callback buttons exist anymore; old ones from removed
  // features get a toast and their message deleted.
  async function handleCallback(query) {
    try {
      await api.answerCallbackQuery({
        callback_query_id: query?.id,
        text: 'این بخش حذف شده',
      });
    } catch {
      // Toast is best-effort.
    }
    await deleteBestEffort(query?.message?.chat?.id, query?.message?.message_id);
  }

  return { handleMessage, handleCallback };
}
