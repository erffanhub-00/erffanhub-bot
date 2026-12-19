# AGENTS.md — Erffan Hub Start-Only Bot (v5.2.1)

## What this is

@erffanhubbot on Telegram Serverless. **Start-only (v5.1.0,
Erfan's decision 2026-12-19): «فقط پیام استارت بماند، بقیه حذف
شود».** The bot does ONE thing: in private chat, `/start`,
`/help`, or any message → ONE welcome message (edited/replaced
in place, never stacks; the user's message deleted where
possible) with colored rich-message URL buttons inside the bubble
(v5.2.0, Bot API 10.3; inline-keyboard fallback on rejection):
💬 پیام به عرفان (channel
Direct Messages, `https://t.me/erffan_hub?direct` derived from
`CHANNEL_URL`), 📣 کانال, 👥 بحث و کمک, 🌐 سایت (omitted if
`SITE_URL = ''`).

Nothing else exists. Do not bring back: group guard, cleaner,
anti-spam, auto-ban, /report, owner alerts, force-join, group
welcome, /status, toggles, submissions, control room, archive,
dashboard, question feature, file library, premium, wallet,
Mini App. Group/channel messages are ignored completely.
Legacy callback buttons: toast «این بخش حذف شده» + delete the
message. The bot needs **no admin rights anywhere** and never
posts to the channel or group.

## Layout

- `tgcloud/handlers/` — thin wiring of the platform `sdk` into
  `lib/flow.js`. Config is imported as a namespace
  (`import * as rawConfig`) so a missing/extra key in the
  owner's local config.js can never break compile.
- `tgcloud/lib/flow.js` — all logic, dependency-injected
  (`{ api, store, cfg }`), tested with fakes.
- `tgcloud/lib/pure.js` — URL config resolution, DM URL,
  welcome text.
- `tgcloud/lib/keyboards.js` — the welcome URL button rows.
- `tgcloud/lib/rich-buttons.js` — small rich-buttons helper
  (builders + send/edit with inline-keyboard fallback). The sdk
  `api` proxy dispatches any Bot API method by name, so
  `sendRichMessage` needs no SDK update; failures throw with
  `.code`/`.description`.
- `tgcloud/lib/store.js` + `tgcloud/schema.js` — `settings` is
  the only table; it remembers each user's live welcome message
  id. All legacy tables were dropped live on 2026-12-19; no
  migrate is needed.
- `tgcloud/lib/config.js` — only `CHANNEL_URL` / `GROUP_URL`
  are read (empty = defaults); `SITE_URL` optional. All other
  keys are legacy, unread, zero-safe.

## Rules

- NEVER add a new required export to `config.js` — the owner's
  real config never receives new keys from a push.
- No tokens or real IDs in code, tests or docs. Persian RTL UI.
  Clean code, no dead code, no hardcoded counts in docs.

## Deploy (owner, after push approval)

1. Enable **Direct Messages** on the Erffan Hub channel (so 💬
   works). Nothing else: no admin rights, no BotFather changes.
2. `git pull`, `npx tgcloud push --force` (no migrate).
3. `/start` the bot: one welcome with buttons; send another
   message: same welcome edited, no stack.

## Test

```sh
npm test
npm run check
```
