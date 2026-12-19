import { table, integer, text, sql } from 'sdk/db';

// Erffan Hub minimal bot database (v4.0.0). Only tables actually
// used are declared: settings, users, reports, events. No foreign
// keys: the runtime runs with PRAGMA foreign_keys off, so integrity
// is the application's job. Timestamps are epoch milliseconds.
//
// Migration note: tables from removed features (the v3 submissions
// table, the old file-library tables) are simply no longer
// declared or read. They stay in the live database, unused and
// harmless — `tgcloud migrate` only adds what is declared here and
// never needs to delete old data. v4.0.0 changes no columns, so no
// migrate is required for this upgrade.

export const settings = table('settings', {
  key: text('key').primaryKey(),
  value: text('value'),
});

// One row per member the bot saw join «بحث و کمک» (anti-spam
// new-member window). Everything comes from the Telegram update
// itself; the bot never asks for personal information.
export const users = table('users', {
  user_id: integer('user_id').primaryKey(),
  username: text('username'),
  first_name: text('first_name'),
  last_name: text('last_name'),
  language_code: text('language_code'),
  is_premium: integer('is_premium').notNull().default(0),
  // When the bot saw this user join «بحث و کمک». Null = joined
  // before the bot watched, treated as an established member.
  group_joined_at: integer('group_joined_at'),
  first_seen: integer('first_seen'),
  last_seen: integer('last_seen'),
});

// Member /report cases. status: 'pending' (alert in the owner's
// private chat) -> 'deleted' (owner deleted + banned) or
// 'dismissed'. control_message_id is a legacy column name from
// v3; it now holds the owner-DM alert message id.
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

// Append-only spam log: kind 'spam'. Only feeds the
// repeat-offender auto-ban check; nothing is shown to anyone.
export const events = table('events', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  kind: text('kind'),
  user_id: integer('user_id'),
  username: text('username'),
  detail: text('detail'),
  created_at: integer('created_at').default(sql`(unixepoch())`),
});
