import { table, text } from 'sdk/db';

// Start-only bot database (v5.0.0): only the settings table is
// declared (it holds each user's live welcome message id).
// Tables from removed features stay in the live database,
// undeclared, unused and harmless — no migrate is required.

export const settings = table('settings', {
  key: text('key').primaryKey(),
  value: text('value'),
});
