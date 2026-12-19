import { table, integer, text } from 'sdk/db';

// Start-only bot database (v5.0.1): settings is the only live
// table (it holds each user's live welcome message id).
//
// One-time cleanup: the 16 tables below are leftovers from
// removed features. Undeclared tables are never dropped, so
// they are declared deprecated here; `npx tgcloud migrate`
// then offers each as a warning drop to confirm. After the
// drops are applied, remove these declarations in a later
// change. Only settings remains.

export const settings = table('settings', {
  key: text('key').primaryKey(),
  value: text('value'),
});

const gone = (name, column = 'id', type = integer) =>
  table(name, { [column]: type(column) })
    .deprecated('removed feature, start-only bot v5');

export const downloads = gone('downloads');
export const drafts = gone('drafts');
export const events = gone('events');
export const expiringMessages = gone('expiring_messages');
export const fileParts = gone('file_parts');
export const fileVersions = gone('file_versions');
export const files = gone('files', 'id', text);
export const githubCache = gone('github_cache');
export const newsItems = gone('news_items');
export const publishLog = gone('publish_log');
export const reports = gone('reports');
export const rssFeeds = gone('rss_feeds');
export const submissions = gone('submissions');
export const supportMessages = gone('support_messages');
export const users = gone('users', 'user_id');
export const walletTransactions = gone('wallet_transactions');
