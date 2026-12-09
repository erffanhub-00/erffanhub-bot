// Fill these in locally before the first deploy. The repo copy
// keeps placeholders (0 / '') — never commit real ids or the card
// number. After filling them in, keep the real values out of git:
//   git update-index --skip-worktree tgcloud/lib/config.js
// IDs are numbers (negative for channels/groups); get them from
// @userinfobot / @getmyid_bot.

// Numeric Telegram user id of the bot owner. While it is 0,
// isOwner() refuses everyone.
export const OWNER_TELEGRAM_ID = 0;

// Channel and public group the bot is connected to (force-join).
// 0 means "not configured yet" — that check is skipped until set.
export const CHANNEL_ID = 0;
export const GROUP_ID = 0;

// Private database group (only the owner + the bot). Files sent here
// become library files. 0 means "not configured yet".
export const DB_GROUP_ID = 0;

// Public join links shown on the force-join screen.
export const CHANNEL_URL = '';
export const GROUP_URL = '';

// Private receipts group (owner + bot) for wallet top-up receipts,
// and the card number shown to users for card-to-card top-ups.
// Both are filled in locally only; the card is shown to users by
// the bot at runtime, it is never committed.
export const RECEIPTS_GROUP_ID = 0;
export const CARD_NUMBER = '';

// GitHub username whose public repos are shown on /projects.
export const GITHUB_USER = 'erffanhub-00';

// Social links shown on /socials. Edit freely.
export const SOCIALS = [
  { label: 'تلگرام', url: 'https://t.me/erffan_hub' },
  { label: 'ایکس', url: 'https://x.com/Erffanhub_00' },
  { label: 'گیت‌هاب', url: 'https://github.com/erffanhub-00' },
];
