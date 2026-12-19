// Database helpers: settings, users, reports, events.
// Minimal (v4.0.0): no submissions — builds/questions go to the
// channel Direct Messages, not this bot.

import { db } from 'sdk';
import { eq } from 'sdk/db';
import { settings, users, reports, events } from '../schema.js';
import { buildUserRow } from './pure.js';

export async function getSetting(key) {
  const row = await db.select().from(settings).where(eq(settings.key, key)).get();
  return row ? row.value : null;
}

export async function setSetting(key, value) {
  const existing = await getSetting(key);
  if (existing === null) {
    await db.insert(settings).values({ key, value }).run();
  } else {
    await db.update(settings).set({ value }).where(eq(settings.key, key)).run();
  }
}

export async function deleteSetting(key) {
  await db.delete(settings).where(eq(settings.key, key)).run();
}

// --- Users (only for the anti-spam new-member window) ---

export async function getUser(userId) {
  if (!userId) return null;
  return db.select().from(users).where(eq(users.user_id, Number(userId))).get();
}

// Remember when a member joined the public group. Only the first
// join is kept; unknown join time = established member.
export async function markGroupJoined(from, nowMs) {
  if (!from?.id) return;
  const existing = await getUser(from.id);
  if (!existing) {
    const row = buildUserRow(from, null, nowMs);
    row.group_joined_at = nowMs;
    await db.insert(users).values(row).run();
  } else if (!existing.group_joined_at) {
    await db
      .update(users)
      .set({ group_joined_at: nowMs })
      .where(eq(users.user_id, Number(from.id)))
      .run();
  }
}

// --- Reports (/report in the public group) ---

export async function insertReport(report) {
  await db.insert(reports).values(report).run();
  // No returning() on this runtime: find the row just written.
  const rows = await db.select().from(reports).all();
  const mine = rows
    .filter((r) => r.reporter_id === report.reporter_id && r.created_at === report.created_at)
    .sort((a, b) => b.id - a.id);
  return mine[0] || null;
}

export async function getReport(id) {
  if (!id) return null;
  return db.select().from(reports).where(eq(reports.id, Number(id))).get();
}

export async function updateReport(id, patch) {
  await db.update(reports).set(patch).where(eq(reports.id, Number(id))).run();
}

// Dedupe: one pending alert per reported message.
export async function findPendingReport(chatId, messageId) {
  const rows = await db.select().from(reports).all();
  return (
    rows.find(
      (r) =>
        r.status === 'pending' &&
        Number(r.chat_id) === Number(chatId) &&
        Number(r.message_id) === Number(messageId),
    ) || null
  );
}

// --- Events (spam log; feeds the repeat-offender check only) ---

export async function insertEvent(event) {
  await db.insert(events).values(event).run();
}

export async function listEvents(kind) {
  const rows = await db.select().from(events).all();
  return kind ? rows.filter((r) => r.kind === kind) : rows;
}
