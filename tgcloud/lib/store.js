// Database helpers: settings, users, submissions, reports, events.
// Single implementation used by both handlers (via lib/flow.js).

import { db } from 'sdk';
import { eq } from 'sdk/db';
import { settings, users, submissions, reports, events } from '../schema.js';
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

// --- Users ---

export async function getUser(userId) {
  if (!userId) return null;
  return db.select().from(users).where(eq(users.user_id, Number(userId))).get();
}

export async function trackUser(from) {
  if (!from?.id) return null;
  const existing = await getUser(from.id);
  const row = buildUserRow(from, existing || null, Date.now());
  if (existing) {
    await db
      .update(users)
      .set({
        username: row.username,
        first_name: row.first_name,
        last_name: row.last_name,
        language_code: row.language_code,
        is_premium: row.is_premium,
        last_seen: row.last_seen,
      })
      .where(eq(users.user_id, row.user_id))
      .run();
  } else {
    await db.insert(users).values(row).run();
  }
  return row;
}

// Remember when a member joined the public group (anti-spam's
// new-member window). Only the first join is kept.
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

export async function countUsers() {
  const rows = await db.select().from(users).all();
  return rows.length;
}

// --- Submissions ---

export async function insertSubmission(sub) {
  await db.insert(submissions).values(sub).run();
  // No returning() on this runtime: find the row just written.
  const rows = await db.select().from(submissions).all();
  const mine = rows
    .filter((r) => r.user_id === sub.user_id && r.created_at === sub.created_at)
    .sort((a, b) => b.id - a.id);
  return mine[0] || null;
}

export async function getSubmission(id) {
  if (!id) return null;
  return db.select().from(submissions).where(eq(submissions.id, Number(id))).get();
}

export async function updateSubmission(id, patch) {
  await db.update(submissions).set(patch).where(eq(submissions.id, Number(id))).run();
}

export async function listSubmissionsByUser(userId) {
  const rows = await db.select().from(submissions).all();
  return rows.filter((r) => Number(r.user_id) === Number(userId));
}

export async function listPendingSubmissions() {
  const rows = await db.select().from(submissions).all();
  return rows
    .filter((r) => r.status === 'pending')
    .sort((a, b) => Number(a.created_at || 0) - Number(b.created_at || 0));
}

export async function countSubmissionsByStatus() {
  const rows = await db.select().from(submissions).all();
  const out = { pending: 0, published: 0, rejected: 0, withdrawn: 0 };
  for (const r of rows) {
    if (r.kind === 'build' && out[r.status] !== undefined) out[r.status] += 1;
  }
  return out;
}

// --- Reports ---

export async function insertReport(report) {
  await db.insert(reports).values(report).run();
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

export async function countReports() {
  const rows = await db.select().from(reports).all();
  return rows.length;
}

export async function listReports() {
  return db.select().from(reports).all();
}

// --- Events (spam / idea counters) ---

export async function insertEvent(event) {
  await db.insert(events).values(event).run();
}

export async function listEvents(kind) {
  const rows = await db.select().from(events).all();
  return kind ? rows.filter((r) => r.kind === kind) : rows;
}

export async function countEvents(kind) {
  return (await listEvents(kind)).length;
}
