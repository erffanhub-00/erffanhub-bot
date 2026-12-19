import { table, text } from 'sdk/db';

// Start-only bot database: settings is the only table. It holds
// each user's live welcome message id so the welcome is edited
// in place instead of stacking.

export const settings = table('settings', {
  key: text('key').primaryKey(),
  value: text('value'),
});
