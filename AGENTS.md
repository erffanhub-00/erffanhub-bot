# AGENTS.md — Erffan Hub Community Assistant (v3.3.0)

## What this is

@erffanhubbot on Telegram Serverless, repurposed 2026-12-19 from the
file-library bot into the Erffan Hub community assistant. The file
library, premium files, wallet, force-join and dashboard are gone
entirely — do not bring them back.

**Build-only bot (v3.3.0, Erfan's decision 2026-12-19):** the
question feature is REMOVED — no question intake, answer,
publish-question or close flows, no question buttons/cards/
dashboard counts/archive topic. Members ask Erfan through the
**channel Direct Messages** (💬 پیام به عرفان button →
`https://t.me/erffan_hub?direct`, derived from `CHANNEL_URL`).
Legacy question cards in control: a tap only deletes the card +
toast «بخش سؤال حذف شده»; old question DB rows stay untouched. A
leftover 🆘 سؤال‌ها archive topic is left alone and never used.

## The five places — one job each

- **Channel** Erffan Hub: official public output only. The bot
  only posts member builds there. Its Direct Messages are where
  questions/chat happen (owner must enable them in channel
  settings).
- **Public group** «بحث و کمک» (`GROUP_ID`): members talk/help.
  The bot cleans service messages, removes spam, takes `/report`
  (reply-based). Nothing else.
- **Bot private chat**: ONE short welcome on `/start` with a
  PERSISTENT reply keyboard (🚀 فرستادن ساخته / 📦 ساخته‌های من /
  💬 پیام به عرفان / 📚 قوانین / 🔗 لینک‌ها); the welcome is NEVER
  resent automatically. At most ONE live section message per
  user: opening a section edits/replaces the previous one (media
  preview included — old parts deleted). User tap/command/
  submission messages are deleted where possible. TRANSIENT
  confirmations («ساخته‌ت رسید ✅») and error notices carry
  ✖️ بستن and are deleted on the user's next interaction — they
  never linger or stack. Notifications (published/rejected/owner
  message) are separate standalone messages with ✖️ بستن and no
  screen refresh after them. Build flow: prompt with example →
  collect text/photo/document/video (caption, or media first +
  explanation; unsupported types get a transient error, intake
  stays open) → PREVIEW exactly as it will appear
  [✅ ارسال برای بررسی] [✏️ از اول] [❌ لغو] — nothing reaches
  control before ✅ → preview becomes the transient confirmation.
  📦 ساخته‌های من lists the member's builds with status
  (⏳/✅ + channel link/❌/🗑), latest first, refresh button, and
  🗑 پس گرفتن for a pending build (status `withdrawn`, control
  card deleted, archive one-liner).
- **Control group** «اتاق فرمان» (`DB_GROUP_ID`, the old DB
  group): ACTION ONLY. ONE dashboard message (pending builds,
  last-24h spam/reports, cleaner/antispam state, buttons
  📥 در انتظارها / 📊 آمار / ⚙️ تنظیمات) edited in place, never
  duplicated. One card per pending build: media cards ARE the
  media message (caption overflow → header+start caption, full
  text follows, buttons on the last part); long text splits into
  continuations. Resolving deletes EVERY card part — inbox-zero.
  Build card: ✅ publish to channel / ✍️ message maker (stays
  pending, media allowed, cancel restores the full card) /
  ❌ reject. Report cards are compact with 🗑 حذف و بن /
  ✅ بی‌خیال; repeat-offender alerts offer 🚫 بن از گروه. Owner
  commands (`/pending`, `/settings`, `/stats`, `/idea`,
  `/banword`, `/unbanword`, `/cancel`) are deleted and act on the
  dashboard.
- **Archive group** «آرشیو» (`RECEIPTS_GROUP_ID`, the old
  receipts group): RECORD ONLY, in forum-topic sections the bot
  creates and caches (🚀 ساخته‌ها / 🛡 گزارش‌ها / 📊 آمار; needs
  Topics enabled + bot `can_manage_topics`). If topics are
  unavailable, records fall back to General with a section
  hashtag header — never crash, never lose a record. Every
  record preserves EVERYTHING: full text (split if long), the
  media itself resent by file_id, author, dates, outcome,
  channel link. Withdrawn builds leave a one-liner. No buttons,
  no decisions, ever. Ideas (`#ایده`) go to General.

Principle: control = present/action, archive = past/record.
Nothing stacks, nothing lingers, nothing is resent, nothing is
silently truncated.

## Layout

- `tgcloud/handlers/` — `message.js`, `callback_query.js`: thin
  wiring of the platform `sdk` into `lib/flow.js`. Config is
  imported as a namespace (`import * as rawConfig`) so a missing
  or extra key in the owner's local config.js can never break
  compile.
- `tgcloud/lib/flow.js` — all logic, dependency-injected
  (`{ api, store, cfg }`), tested with fakes in
  `test/flow.test.js`.
- `tgcloud/lib/pure.js` — role routing, service-message
  detection, media detection, text splitting, anti-spam verdicts,
  submission validation/rate limits, archive sections, all texts
  (RTL-safe: hashtags at line ends, links on their own lines).
- `tgcloud/lib/keyboards.js` — persistent reply keyboard + inline
  keyboards; decision buttons only ever appear in the control
  group.
- `tgcloud/lib/store.js` — database helpers (settings, users,
  submissions, reports, events).
- `tgcloud/lib/config.js` — placeholders in the repo; the owner's
  real values live only on his machine.
- `tgcloud/schema.js` — settings, users, submissions, reports,
  events. No foreign keys.

## Rules

- Bot-only on Telegram Serverless. No Cloudflare Worker, no D1,
  no KV, no Mini App/dashboard, no endpoints.
- NEVER add a new required export to `config.js` — the owner's
  real config never receives new keys from a push (a missing
  export once broke the deploy compile). New settings are
  optional with safe defaults: `resolveConfig` in pure.js +
  toggles in the settings table (cleaner/antispam default ON,
  banned words default list). Runtime state (section/transient/
  dashboard/card-part/topic ids, intake draft, awaiting reply)
  lives in the settings table, not config.
- Owner-only surfaces: control group, archive group, decision
  buttons, owner tools. The bot ignores everyone else there, and
  decision callbacks check both owner id AND control-group role.
  Legacy `ok:`/`no:` build buttons still resolve; legacy question
  buttons only delete the card + toast.
- Rate limits are checked BEFORE intake opens (pending limit /
  daily cap) so nobody fills a form for nothing, and again at
  preview confirm. Blocked intake clears state with the reason
  on the prompt screen; fixable input (too short, unsupported
  media) is a transient error and intake stays open. The owner
  is exempt from rate limits.
- Anti-spam must never punish normal discussion: links blocked
  only in a member's first day after the bot saw them join
  (`users.group_joined_at`; unknown join time = established
  member), banned words, flood, repeats. Ordinary spam is logged
  to the archive only; only a repeat offender alerts the control
  group.
- The bot needs Group Privacy OFF (BotFather) to see ordinary
  group messages; delete rights in the public/control/archive
  groups; post rights in the channel; ban rights in «بحث و کمک»
  for حذف و بن; Manage Topics in «آرشیو» for archive sections.
  The owner must enable **Direct Messages** on the channel so
  💬 پیام به عرفان works.
- User data is only what Telegram gives in the update. Never ask
  for phone/location/personal info. No tokens or real IDs in
  code, tests or docs.
- Schema changes need a migration note: old file-library tables
  are undeclared and unused (they stay in the live DB, harmless);
  `tgcloud migrate` adds new tables/columns. v3.3.0 adds no
  columns (`withdrawn` is just a status value).
- Persian RTL UI. Clean code, no TODOs, no dead code, no
  hardcoded counts in docs.

## Deploy (owner, after push approval)

1. Rename groups: old DB group -> «اتاق فرمان», old receipts
   group -> «آرشیو» (owner + bot only in each).
2. Bot admin: channel (post), «بحث و کمک» (delete + ban),
   control (delete), archive (delete + manage topics). Enable
   **Topics** in «آرشیو» so archive sections turn on. Enable
   **Direct Messages** on the channel. Group Privacy off in
   BotFather.
3. Keep existing `config.js` values; no new key required.
4. `git pull`, `npx tgcloud push --force`, `npx tgcloud migrate`
   (migrate still needed if v3.2.0 was never deployed — it adds
   `submissions.media_type` + `media_file_id`).
5. Run the test checklist in README.md / README_fa.md.

## Test

```sh
npm test      # node --test "test/*.test.js"
npm run check # node --check on every source file
```
