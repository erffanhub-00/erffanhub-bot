# AGENTS.md — Erffan Hub Community Assistant (v3.1.1)

## What this is

@erffanhubbot on Telegram Serverless, repurposed 2026-12-19 from the
file-library bot into the Erffan Hub community assistant. The file
library, premium files, wallet, force-join and dashboard are gone
entirely — do not bring them back.

## The five places — one job each

- **Channel** Erffan Hub: official public output only. The bot only
  posts member builds there (never questions).
- **Public group** «بحث و کمک» (`GROUP_ID`): members talk/help. The
  bot cleans service messages, removes spam, takes `/report`
  (reply-based), and posts owner-approved questions there.
- **Bot private chat**: member intake + menu (five shelves, rules,
  links, submit build/question) on ONE screen message edited in
  place; navigation never sends a new message. Member
  notifications (answer, published, closed, rejected, owner
  message) are SEPARATE standalone messages with no buttons —
  never edits of the screen; the home screen is refreshed below
  them (old screen deleted, stored id updated).
- **Control group** «اتاق فرمان» (`DB_GROUP_ID`, the old DB group):
  ACTION ONLY. One compact card per pending item, report cards,
  repeat-offender alerts, owner tools (`/pending`, `/settings`,
  `/stats`, `/idea`, `/banword`, `/unbanword`, `/cancel`) sharing
  ONE edited tool message; owner command messages are deleted.
  Question card: ✍️ answer privately / 📣 publish to «بحث و کمک» /
  ❌ close. Build card: ✅ publish to channel / ✍️ message maker
  (stays pending) / ❌ reject. Answer/message writing is captured
  from the owner's next control message (state persisted in
  settings, cancel restores the card). Resolved cards are deleted
  — inbox-zero. No history, no duplicate cards.
- **Archive group** «آرشیو» (`RECEIPTS_GROUP_ID`, the old receipts
  group): RECORD ONLY. Published builds, answered questions (Q&A),
  link, moderation log, stats snapshots, idea bank (`#ایده`). No
  buttons, no decisions, ever.

Principle: control = present/action, archive = past/record. Items
move control -> archive after the decision.

## Layout

- `tgcloud/handlers/` — `message.js`, `callback_query.js`: thin
  wiring of the platform `sdk` into `lib/flow.js`. Config is
  imported as a namespace (`import * as rawConfig`) so a missing or
  extra key in the owner's local config.js can never break compile.
- `tgcloud/lib/flow.js` — all logic, dependency-injected
  (`{ api, store, cfg }`), tested with fakes in `test/flow.test.js`.
- `tgcloud/lib/pure.js` — role routing, service-message detection,
  anti-spam verdicts, submission validation/rate limits, all texts
  (RTL-safe: hashtags at line ends, links on their own lines).
- `tgcloud/lib/keyboards.js` — inline keyboards; decision buttons
  only ever appear in the control group.
- `tgcloud/lib/store.js` — database helpers (settings, users,
  submissions, reports, events).
- `tgcloud/lib/config.js` — placeholders in the repo; the owner's
  real values live only on his machine.
- `tgcloud/schema.js` — settings, users, submissions, reports,
  events. No foreign keys.

## Rules

- Bot-only on Telegram Serverless. No Cloudflare Worker, no D1, no
  KV, no Mini App/dashboard, no endpoints.
- NEVER add a new required export to `config.js` — the owner's real
  config never receives new keys from a push (a missing export once
  broke the deploy compile). New settings are optional with safe
  defaults: `resolveConfig` in pure.js + toggles in the settings
  table (cleaner/antispam default ON, banned words default list).
- Owner-only surfaces: control group, archive group, decision
  buttons, owner tools. The bot ignores everyone else there, and
  decision callbacks check both owner id AND control-group role.
- Anti-spam must never punish normal discussion: links blocked only
  in a member's first day after the bot saw them join
  (`users.group_joined_at`; unknown join time = established member),
  banned words, flood, repeats. Ordinary spam is logged to the
  archive only; only a repeat offender alerts the control group.
- The bot needs Group Privacy OFF (BotFather) to see ordinary group
  messages, and delete rights in the public/control/archive groups,
  post rights in the channel.
- User data is only what Telegram gives in the update. Never ask
  for phone/location/personal info. No tokens or real IDs in code,
  tests or docs.
- Schema changes need a migration note: old file-library tables are
  undeclared and unused (they stay in the live DB, harmless);
  `tgcloud migrate` adds new tables/columns.
- Persian RTL UI. Clean code, no TODOs, no dead code, no hardcoded
  counts in docs.

## Deploy (owner, after push approval)

1. Rename groups: old DB group -> «اتاق فرمان», old receipts group
   -> «آرشیو» (owner + bot only in each).
2. Bot admin: channel (post), «بحث و کمک» (delete), control
   (delete), archive (delete). Group Privacy off in BotFather.
3. Keep existing `config.js` values; no new key required.
4. `git pull`, `npx tgcloud push`, `npx tgcloud migrate`.
5. Run the test checklist in README.md / README_fa.md.

## Test

```sh
npm test      # node --test "test/*.test.js"
npm run check # node --check on every source file
```
