# AGENTS.md — Erffan Hub Community Assistant (v3.2.0)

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
- **Bot private chat**: ONE welcome on `/start` with a PERSISTENT
  reply keyboard (🚀 فرستادن ساخته / 🆘 پرسیدن سؤال / 📚 قوانین /
  🔗 لینک‌ها) that stays at the bottom forever. The welcome is
  NEVER resent automatically. Sections (rules/links/prompts) are
  short messages edited in place; 🏠 بازگشت returns the same
  message to a SHORT menu. Notifications and confirmations are
  separate standalone messages, no buttons, NO screen refresh
  after them. Intake accepts text, photo, document and video —
  caption on the media, or media first + explanation text after;
  unsupported types (sticker/voice/…) get a clear message and
  intake stays open. Long text up to a full Telegram message.
- **Control group** «اتاق فرمان» (`DB_GROUP_ID`, the old DB group):
  ACTION ONLY. ONE dashboard message (pending question/build
  counts, last-24h spam/reports, cleaner/antispam state, buttons
  📥 در انتظارها / 📊 آمار / ⚙️ تنظیمات) edited in place, never
  duplicated; sub-views edit the same message. One card per
  pending item below it: media cards ARE the media message
  (caption overflow → header+start caption, full text follows,
  buttons on the last part); long text splits into continuations.
  Resolving deletes EVERY card part — inbox-zero. Question card:
  ✍️ answer privately / 📣 publish to «بحث و کمک» / ❌ close.
  Build card: ✅ publish to channel / ✍️ message maker (stays
  pending) / ❌ reject. Answer/message capture accepts
  text/photo/document/video (state persisted, cancel restores the
  full card). Report cards are compact with 🗑 حذف و بن / ✅ بی‌خیال;
  repeat-offender alerts offer 🚫 بن از گروه. Owner commands
  (`/pending`, `/settings`, `/stats`, `/idea`, `/banword`,
  `/unbanword`, `/cancel`) are deleted and act on the dashboard.
- **Archive group** «آرشیو» (`RECEIPTS_GROUP_ID`, the old receipts
  group): RECORD ONLY, in forum-topic sections the bot creates
  and caches (🚀 ساخته‌ها / 🆘 سؤال‌ها / 🛡 گزارش‌ها / 📊 آمار;
  needs Topics enabled + bot `can_manage_topics`). If topics are
  unavailable, records fall back to General with a section
  hashtag header — never crash, never lose a record. Every record
  preserves EVERYTHING: full text (split if long), the media
  itself resent by file_id, author, dates, outcome, answer text
  and media, channel/group link. No buttons, no decisions, ever.
  Ideas (`#ایده`) go to General.

Principle: control = present/action, archive = past/record. Items
move control -> archive after the decision. Nothing stacks,
nothing is resent, nothing is silently truncated.

## Layout

- `tgcloud/handlers/` — `message.js`, `callback_query.js`: thin
  wiring of the platform `sdk` into `lib/flow.js`. Config is
  imported as a namespace (`import * as rawConfig`) so a missing or
  extra key in the owner's local config.js can never break compile.
- `tgcloud/lib/flow.js` — all logic, dependency-injected
  (`{ api, store, cfg }`), tested with fakes in `test/flow.test.js`.
- `tgcloud/lib/pure.js` — role routing, service-message detection,
  media detection, text splitting, anti-spam verdicts, submission
  validation/rate limits, archive sections, all texts (RTL-safe:
  hashtags at line ends, links on their own lines).
- `tgcloud/lib/keyboards.js` — persistent reply keyboard + inline
  keyboards; decision buttons only ever appear in the control group.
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
  Runtime state (section/dashboard/card-part/topic ids, intake,
  awaiting reply) lives in the settings table, not config.
- Owner-only surfaces: control group, archive group, decision
  buttons, owner tools. The bot ignores everyone else there, and
  decision callbacks check both owner id AND control-group role.
  Legacy `ok:`/`no:` card buttons still resolve sensibly.
- Blocked intake (pending limit / duplicate / not configured)
  clears state with the reason shown; fixable input (too short)
  keeps intake open. The owner is exempt from rate limits.
- Anti-spam must never punish normal discussion: links blocked only
  in a member's first day after the bot saw them join
  (`users.group_joined_at`; unknown join time = established member),
  banned words, flood, repeats. Ordinary spam is logged to the
  archive only; only a repeat offender alerts the control group.
- The bot needs Group Privacy OFF (BotFather) to see ordinary group
  messages; delete rights in the public/control/archive groups;
  post rights in the channel; ban rights in «بحث و کمک» for
  حذف و بن; Manage Topics in «آرشیو» for archive sections.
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
2. Bot admin: channel (post), «بحث و کمک» (delete + ban), control
   (delete), archive (delete + manage topics). Enable **Topics**
   in «آرشیو» so archive sections turn on. Group Privacy off in
   BotFather.
3. Keep existing `config.js` values; no new key required.
4. `git pull`, `npx tgcloud push --force`, `npx tgcloud migrate`
   (v3.2.0 adds `submissions.media_type` + `media_file_id`).
5. Run the test checklist in README.md / README_fa.md.

## Test

```sh
npm test      # node --test "test/*.test.js"
npm run check # node --check on every source file
```
