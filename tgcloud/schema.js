import { table, integer, text, sql } from 'sdk/db';

// Erffan Hub community assistant database. No foreign keys: the
// runtime runs with PRAGMA foreign_keys off, so integrity is the
// application's job. Timestamps are epoch milliseconds (Date.now()).
//
// Migration note: the old file-library tables (files, file_parts,
// file_versions, downloads, wallet_transactions, github_cache,
// expiring_messages, support_messages) are simply no longer declared
// or read. They stay in the live database, unused and harmless —
// `tgcloud migrate` only adds the new tables/columns below. The
// `users` table keeps its name; its old phone/balance/is_member
// columns stay in the live DB, unused.

export const settings = table('settings', {
  key: text('key').primaryKey(),
  value: text('value'),
});

// One row per Telegram user that ever interacted with the bot.
// Everything comes from the Telegram update itself; the bot never
// asks for personal information.
export const users = table('users', {
  user_id: integer('user_id').primaryKey(),
  username: text('username'),
  first_name: text('first_name'),
  last_name: text('last_name'),
  language_code: text('language_code'),
  is_premium: integer('is_premium').notNull().default(0),
  // When the bot saw this user join «بحث و کمک» (new-member link
  // block). Null = joined before the bot watched, treated as an
  // established member.
  group_joined_at: integer('group_joined_at'),
  first_seen: integer('first_seen'),
  last_seen: integer('last_seen'),
});

// Member builds waiting for, or decided by, the owner (build-only
// since v3.3.0; legacy 'question' rows from v3.2 stay untouched as
// history and are never read by the flow).
// status: 'pending' (card sits in the control group) ->
// 'published' (build to channel), 'rejected', or 'withdrawn'
// (member took it back from 📦 ساخته‌های من). The control card is
// deleted on resolution; the archive keeps the full record.
// Migration note (v3.1.0): `answer_text` was added for the removed
// question feature; it stays unused. Migration note (v3.2.0):
// `media_type` + `media_file_id` (nullable) — builds may carry a
// photo, document or video. `photo_file_id` stays for legacy rows
// and is still filled for photos. v3.3.0 adds no columns.
export const submissions = table('submissions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  // 'build' (legacy rows may say 'question')
  kind: text('kind'),
  user_id: integer('user_id'),
  username: text('username'),
  display_name: text('display_name'),
  text: text('text'),
  photo_file_id: text('photo_file_id'),
  // 'photo' | 'document' | 'video' | null (text only)
  media_type: text('media_type'),
  media_file_id: text('media_file_id'),
  status: text('status').notNull().default('pending'),
  control_message_id: integer('control_message_id'),
  channel_message_id: integer('channel_message_id'),
  answer_text: text('answer_text'),
  created_at: integer('created_at').default(sql`(unixepoch())`),
  decided_at: integer('decided_at'),
});

// Member /report cases. status: 'pending' (card in control) ->
// 'deleted' (owner deleted the reported message) or 'dismissed'.
export const reports = table('reports', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  reporter_id: integer('reporter_id'),
  reporter_username: text('reporter_username'),
  reporter_name: text('reporter_name'),
  target_user_id: integer('target_user_id'),
  target_username: text('target_username'),
  target_name: text('target_name'),
  chat_id: integer('chat_id'),
  message_id: integer('message_id'),
  text: text('text'),
  status: text('status').notNull().default('pending'),
  control_message_id: integer('control_message_id'),
  created_at: integer('created_at').default(sql`(unixepoch())`),
  decided_at: integer('decided_at'),
});

// Append-only counters/log: kind 'spam' | 'idea'. The human-readable
// record lives in the archive group; this table only feeds /stats
// and the repeat-offender check.
export const events = table('events', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  kind: text('kind'),
  user_id: integer('user_id'),
  username: text('username'),
  detail: text('detail'),
  created_at: integer('created_at').default(sql`(unixepoch())`),
});
