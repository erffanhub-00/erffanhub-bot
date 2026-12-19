# AGENTS.md — Erffan Hub Minimal Bot (v4.1.0)

## What this is

@erffanhubbot on Telegram Serverless. **Minimal bot (v4.1.0,
Erfan's decision 2026-12-19): the bot does LESS.** The channel
Direct Messages are the inbox — questions and builds go there,
never to this bot. Do not bring back: build submissions,
ساخته‌های من, preview flow, control room «اتاق فرمان», archive
«آرشیو», dashboard, cards, topics, stats, settings UI,
persistent keyboard sections, question feature, file library,
premium, wallet, Mini App.

## The only jobs left (what channel DM cannot do)

- **Private chat**: `/start`, `/help`, and literally any other
  message → ONE short welcome («سؤال یا ساخته‌ات را از دایرکت
  کانال بفرست») with inline URL buttons only: 💬 پیام به عرفان
  (`https://t.me/erffan_hub?direct`, derived from `CHANNEL_URL`),
  📣 کانال, 👥 بحث و کمک, 🌐 سایت (omitted if `SITE_URL = ''`).
  One live pointer message per user, edited/replaced in place —
  never stacks, no intake state at all. User messages deleted
  where possible. **Force-join gate** (v4.1.0, default ON): if
  not a member of BOTH channel and group, the welcome becomes
  join buttons + [✅ عضو شدم] recheck (`join:check`).
- **Public group** «بحث و کمک» (`GROUP_ID`) guard: delete
  join/leave/service messages; anti-spam for new members
  (links in first day, flood, repeat, banned words) with silent
  deletion; repeat offender (3 spam / 24h) auto-banned with one
  alert to the owner's private chat ([↩️ رفع بن] [✅ باشه]).
  **Force-join** (default ON): speaking requires channel
  membership (`getChatMember`, positive cached 10 min in
  settings, negative never cached, owner/admins exempt,
  fail-open on API errors + event logged). Non-member message
  deleted + ONE notice tagging them with [📣 عضویت در کانال],
  deleted once they join/speak allowed. **Group welcome**
  (default ON): new member → ONE short welcome tagging them
  with [💬 پیام به عرفان][📣 کانال]; previous welcome deleted,
  only one alive. Erfan must turn OFF Telegram's own group
  Welcome Message to avoid doubles. Channel welcome is the
  existing pinned post only — bot never posts/pins to channel
  (no /pinwelcome; Erfan rejected it 2026-12-19).
  `/report` (reply-based) → compact alert to the owner's
  private chat (reporter, offender, excerpt, group link) with
  [🗑 حذف و بن] [✅ بی‌خیال]; acting deletes the alert. One
  pending alert per reported message (dedupe).
- **Owner private commands**: `/status` (one short message,
  edited/replaced), `/cleaner on|off`, `/antispam on|off`,
  `/forcejoin on|off`, `/welcome on|off` (stored in settings,
  default ON). Nothing else.

Legacy buttons/cards anywhere (build cards, dashboard, preview,
questions, …): tap → delete message if possible + toast
«این بخش حذف شده». Old control/archive groups are ignored
entirely; Erfan can delete or ignore them.

## Layout

- `tgcloud/handlers/` — `message.js`, `callback_query.js`: thin
  wiring of the platform `sdk` into `lib/flow.js`. Config is
  imported as a namespace (`import * as rawConfig`) so a missing
  or extra key in the owner's local config.js can never break
  compile.
- `tgcloud/lib/flow.js` — all logic, dependency-injected
  (`{ api, store, cfg }`), tested with fakes.
- `tgcloud/lib/pure.js` — config resolution, DM URL, role
  routing, service-message detection, anti-spam verdicts, texts
  (RTL-safe: links on their own lines).
- `tgcloud/lib/keyboards.js` — welcome URL buttons + the two
  owner alert keyboards. Nothing else.
- `tgcloud/lib/store.js` — settings, users, reports, events.
- `tgcloud/lib/config.js` — placeholders in the repo; the owner's
  real values live only on his machine. `DB_GROUP_ID` /
  `RECEIPTS_GROUP_ID` are legacy, unread, safe at zero.
- `tgcloud/schema.js` — settings, users, reports, events only.

## Rules

- Bot-only on Telegram Serverless. No Cloudflare Worker, no D1,
  no KV, no Mini App/dashboard, no endpoints.
- NEVER add a new required export to `config.js` — the owner's
  real config never receives new keys from a push. New settings
  are optional with safe defaults (`resolveConfig` + settings
  table). Zero/missing ids never crash.
- Owner-only surfaces: `/status`, toggles, report/ban buttons
  (checked by owner id). Anti-spam never punishes normal
  discussion: links blocked only in a member's first day after
  the bot saw them join (`users.group_joined_at`; unknown join
  time = established), banned words, flood, repeats. No alert
  per spam deletion — only repeat-offender and /report alerts,
  both to the owner's private chat, never a group.
- The bot needs Group Privacy OFF (BotFather) to see ordinary
  group messages, delete + ban rights in «بحث و کمک», and
  **admin in the channel** too (for `getChatMember` force-join
  checks; it never posts there). The owner must enable
  **Direct Messages** on the channel so 💬 works, and turn OFF
  Telegram's own group Welcome Message (bot sends its own).
- User data is only what Telegram gives in the update. Never ask
  for phone/location/personal info. No tokens or real IDs in
  code, tests or docs.
- Schema: old tables from removed features stay in the live DB,
  undeclared and harmless. v4.1.0 changes no columns (settings keys only) — no
  migrate required.
- Persian RTL UI. Clean code, no TODOs, no dead code, no
  hardcoded counts in docs.

## Deploy (owner, after push approval)

1. Enable **Direct Messages** on the Erffan Hub channel.
2. Bot admin in «بحث و کمک» with delete + ban rights, and
   admin in the channel (force-join membership checks only).
   Group Privacy off in BotFather. Turn OFF Telegram's own
   group Welcome Message. Control/archive groups no longer
   needed — delete or ignore them.
3. Keep existing `config.js` values; no new key required.
4. `git pull`, `npx tgcloud push --force` (no migrate needed).
5. Run the test checklist in README.md / README_fa.md.

## Test

```sh
npm test      # node --test "test/*.test.js"
npm run check # node --check on every source file
```
