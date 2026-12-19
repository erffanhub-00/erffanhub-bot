// Fill these in before the first deploy. No real secrets live here.
// IDs are numbers (negative for channels/groups); get them from
// @userinfobot / @getmyid_bot.
//
// IMPORTANT: never add a new REQUIRED export to this file. The
// owner's real config.js on his machine never receives new keys from
// a push, and a missing export once broke the deploy compile. New
// settings must be optional with safe defaults (see resolveConfig in
// pure.js and the toggles stored in the settings table).

// Numeric Telegram user id of the bot owner (Erfan). While it is 0,
// isOwner() refuses everyone.
export const OWNER_TELEGRAM_ID = 0;

// The channel (official public output) and the public discussion
// group «بحث و کمک» (members talk and help). 0 = not configured yet.
export const CHANNEL_ID = 0;
export const GROUP_ID = 0;

// Private control group «اتاق فرمان» (only the owner + the bot):
// ACTION ONLY — pending approvals, reports and alerts that need the
// owner's decision. Resolved items are deleted (inbox-zero).
// This reuses the old file-library DB group id. 0 = not configured.
export const DB_GROUP_ID = 0;

// Private archive group «آرشیو» (only the owner + the bot):
// RECORD ONLY — published builds/questions, moderation log, stats
// snapshots and the idea bank. No buttons, no decisions.
// This reuses the old receipts group id. 0 = not configured.
export const RECEIPTS_GROUP_ID = 0;

// Public links shown in the bot menu. Empty = the defaults in
// resolveConfig (pure.js) are used.
export const CHANNEL_URL = '';
export const GROUP_URL = '';

// Legacy keys from the file-library bot. No longer used; kept here so
// an old local config.js stays valid. Safe to delete locally.
export const CARD_NUMBER = '';
export const GITHUB_USER = 'erffanhub-00';
export const SOCIALS = [];
