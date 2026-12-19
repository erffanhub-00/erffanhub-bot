# Erffan Hub Community Assistant — @erffanhubbot

A Telegram bot on **Telegram Serverless** (no server, no Cloudflare
Worker, no Mini App) that runs the Erffan Hub community. It replaced
the old file-library bot entirely: no file library, no premium
files, no wallet, no force-join, no dashboard.

**This bot is build-only.** The question feature is removed;
questions and chat with Erfan go through the **channel Direct
Messages** (💬 پیام به عرفان button).

## The five places — one job each

| Place | Job |
| --- | --- |
| **Channel** Erffan Hub | Official public output only; its Direct Messages are for questions/chat with Erfan |
| **Public group** «بحث و کمک» | Members talk and help each other |
| **Bot private chat** | Submit builds + track your own builds, nothing else |
| **Control group** «اتاق فرمان» (private, owner + bot) | **Action only** — pending cards, reports, alerts. Every message needs the owner's decision; when resolved, the bot deletes it. Inbox-zero. |
| **Archive group** «آرشیو» (private, owner + bot) | **Record only** — published builds, moderation log, stats snapshots, idea bank. No buttons, no decisions. |

Principle: **control = present/action, archive = past/record.** The
bot moves every item from control to archive after the decision.

The two private groups are the same groups the old file bot used:
the old DB group becomes «اتاق فرمان», the old receipts group
becomes «آرشیو». Their IDs in `config.js` do not change.

## What it does

- **Messages never pile up** — `/start` sends ONE short welcome
  with a persistent reply keyboard (🚀 فرستادن ساخته /
  📦 ساخته‌های من / 💬 پیام به عرفان / 📚 قوانین / 🔗 لینک‌ها)
  that stays at the bottom; the welcome is never resent
  automatically. At most ONE live section message per user:
  opening a section edits/replaces the previous one (media
  preview included). Confirmations («ساخته‌ت رسید ✅») and error
  notices carry ✖️ بستن and delete themselves on your next
  interaction — they never linger or stack. Notifications
  (published, rejected, owner message) are separate standalone
  messages with ✖️ بستن and no screen refresh after them.
- **Build submission with preview** — the prompt shows an example
  format (name + what it does + link). Text, photo, document or
  video: caption on the media, or media first and the explanation
  as the next message. Then a **preview** exactly as it will be
  published: ✅ ارسال برای بررسی / ✏️ از اول / ❌ لغو. Nothing
  reaches the control group before ✅. The one-pending and daily
  caps are checked before intake opens (the owner is exempt, so
  he can test his own bot).
- **📦 ساخته‌های من** — your builds with status: ⏳ در بررسی,
  ✅ منتشر شد (with the channel post link), ❌ رد شد,
  🗑 پس گرفته شد; latest first, refresh button. A pending build
  can be **withdrawn** right there: its control card is deleted
  and a one-liner lands in the archive.
- **💬 پیام به عرفان** — questions and chat live in the channel
  Direct Messages, not in this bot. The button opens them
  directly.
- **Control dashboard** — one message edited in place: pending
  builds, last-24h spam/reports, cleaner/anti-spam state, and
  📥 در انتظارها / 📊 آمار / ⚙️ تنظیمات buttons. Each build card
  below it IS the media message; caption overflow continues with
  the full text and buttons on the last part; resolving deletes
  every part. Card actions: ✅ انتشار در کانال (`#ساخته_من`,
  author credit), ✍️ پیام به سازنده (private; build stays
  pending), ❌ رد.
- **Sectioned archive** — records land in forum topics the bot
  creates itself (🚀 ساخته‌ها / 🛡 گزارش‌ها / 📊 آمار). Each
  record preserves everything: full text, the media itself,
  author, dates, outcome, and the channel link. Without topics,
  records fall back to General with a section hashtag header —
  never lost.
- **Group cleaner** — join/leave and other service messages in
  «بحث و کمک» are deleted automatically, so members never see
  "X joined the group" lines.
- **Anti-spam** — links from members in their first day, banned
  words, flood and repeat messages are deleted and logged in the
  archive. Normal discussion is never punished. Only a repeat
  offender alerts the control group. Members can reply to a bad
  message with `/report`; the report card waits in the control
  group, where the owner deletes the message or dismisses it.
- **Owner tools (control group only)** — dashboard buttons or
  `/pending` (review queue), `/settings` (cleaner / anti-spam
  toggles, banned words via `/banword` and `/unbanword`), `/stats`
  (members, builds, spam, reports, ideas — with a button to
  snapshot it into the archive), `/idea <text>` (idea bank).
  Anything the owner sends or forwards in the archive group is
  stored there tagged `#ایده`. Report cards offer 🗑 حذف و بن
  (delete + ban) and repeat-offender alerts offer a ban button.

## Setup (owner steps)

1. **Turn on channel Direct Messages**: in the Erffan Hub channel
   → channel settings → **Direct Messages** on, so the
   💬 پیام به عرفان button works and members ask there.
2. **Rename the two private groups**: old DB group → `اتاق فرمان`,
   old receipts group → `آرشیو`. Only you and the bot inside each.
3. **Bot admin rights**:
   - Channel: admin with **post messages** (to publish builds).
   - «بحث و کمک»: admin with **delete messages** and **ban users**
     (cleaner, anti-spam, delete-and-ban).
   - «اتاق فرمان»: admin with **delete messages**.
   - «آرشیو»: admin with **delete messages** and **manage topics**
     so the bot can create the archive sections.
4. **Privacy mode off**: in BotFather → your bot → Bot Settings →
   Group Privacy → **Turn off**. Without this the bot cannot see
   ordinary group messages, so anti-spam and `/report` will not
   work (service messages and commands still arrive).
5. **Turn on archive Topics**: in «آرشیو» → group settings →
   **Topics** on, and give the bot the manage-topics admin right.
   The bot creates the three topics itself (🚀 ساخته‌ها,
   🛡 گزارش‌ها, 📊 آمار) — do not create them manually. If Topics
   stay off, records land in General with a section hashtag
   header and nothing is lost.
6. **Config**: keep your existing `tgcloud/lib/config.js` values —
   `OWNER_TELEGRAM_ID`, `CHANNEL_ID`, `GROUP_ID`, `DB_GROUP_ID`
   (now the control group), `RECEIPTS_GROUP_ID` (now the archive),
   `CHANNEL_URL`, `GROUP_URL`. No new key is required; the old
   `CARD_NUMBER` / `GITHUB_USER` / `SOCIALS` keys are ignored and
   can be deleted. Never commit real IDs or tokens.
7. **Deploy**:
   ```sh
   git pull
   npx tgcloud push --force
   npx tgcloud migrate
   ```
   v3.3.0 adds no columns; `migrate` is still required if v3.2.0
   was never deployed (it adds `submissions.media_type` and
   `media_file_id`). The old file-library tables stay in the
   database, unused and harmless.

## Test checklist (after deploy)

- [ ] `/start` sends one short welcome with the persistent
      keyboard; no question button anywhere. 💬 پیام به عرفان
      opens the channel Direct Messages.
- [ ] 🚀 فرستادن ساخته → prompt with example; send text →
      preview exactly like the channel post; nothing in
      «اتاق فرمان» yet. ✏️ از اول and ❌ لغو work.
- [ ] Tap ✅ on the preview → «ساخته‌ت رسید» with ✖️ بستن;
      your next tap deletes it by itself. Dashboard + card in
      «اتاق فرمان».
- [ ] Publish the build → `#ساخته_من` post in the channel, full
      record with link in the 🚀 ساخته‌ها archive topic, card
      gone, separate ✖️ notification, no welcome resend.
- [ ] 📦 ساخته‌های من shows statuses; withdraw a pending build →
      control card deleted, one archive line, 🗑 in the list.
- [ ] Photo + caption → the preview is the photo; document
      without caption → bot asks for the explanation; sticker →
      transient ✖️ error, intake still open.
- [ ] Very long text → multi-part card, buttons on the last part;
      after the decision all parts are gone and the full text is
      in the archive.
- [ ] The control dashboard is one message counting pending
      builds only; pending/stats/settings buttons edit it.
- [ ] A new account joins «بحث و کمک» → no "joined" line stays.
      That account posts a link → message deleted, record in the
      🛡 گزارش‌ها topic, nothing in «اتاق فرمان».
- [ ] Reply to a message with `/report` → report card in
      «اتاق فرمان»; 🗑 حذف و بن deletes it and bans the sender.
- [ ] Send/forward a message in «آرشیو» → stored with `#ایده`.

## Develop

```sh
npm test       # node --test "test/*.test.js"
npm run check  # node --check on every source file
```

Layout: `tgcloud/handlers/` wire the platform sdk into
`tgcloud/lib/flow.js` (all logic, dependency-injected and tested
with fakes); `tgcloud/lib/pure.js` holds role routing, spam rules
and texts; `tgcloud/lib/store.js` is the database layer;
`tgcloud/schema.js` declares the tables.

## Me
[![Telegram](https://img.shields.io/badge/Telegram-erffan__hub-blue?style=for-the-badge&logo=telegram)](https://t.me/erffan_hub)
[![Twitter](https://img.shields.io/badge/Twitter-@Erffanhub__00-000000?style=for-the-badge&logo=x&logoColor=white)](https://x.com/Erffanhub_00)
[![Gist](https://img.shields.io/badge/Gist-Profile-000000?style=for-the-badge&logo=github)](https://gist.github.com/erffanhub-00)
[![Github](https://img.shields.io/badge/Github-Profile-000000?style=for-the-badge&logo=github)](https://github.com/erffanhub-00)
