# Erffan Hub Community Assistant — @erffanhubbot

A Telegram bot on **Telegram Serverless** (no server, no Cloudflare
Worker, no Mini App) that runs the Erffan Hub community. It replaced
the old file-library bot entirely: no file library, no premium
files, no wallet, no force-join, no dashboard.

## The five places — one job each

| Place | Job |
| --- | --- |
| **Channel** Erffan Hub | Official public output only |
| **Public group** «بحث و کمک» | Members talk and help each other |
| **Bot private chat** | Member intake + menu |
| **Control group** «اتاق فرمان» (private, owner + bot) | **Action only** — pending cards, reports, alerts. Every message needs the owner's decision; when resolved, the bot deletes it. Inbox-zero. |
| **Archive group** «آرشیو» (private, owner + bot) | **Record only** — published builds, answered questions (Q&A), moderation log, stats snapshots, idea bank. No buttons, no decisions. |

Principle: **control = present/action, archive = past/record.** The
bot moves every item from control to archive after the decision.

The two private groups are the same groups the old file bot used:
the old DB group becomes «اتاق فرمان», the old receipts group
becomes «آرشیو». Their IDs in `config.js` do not change.

## What it does

- **Clean message management, everything in its own section** —
  `/start` sends ONE welcome with a persistent reply keyboard
  (🚀 فرستادن ساخته / 🆘 پرسیدن سؤال / 📚 قوانین / 🔗 لینک‌ها)
  that stays at the bottom; the welcome is never resent
  automatically. Each section (rules, links, submit prompt) is a
  short message edited in place, and 🏠 بازگشت returns it to a
  short menu. Notifications (answer, published, closed, rejected,
  owner message) and submit confirmations are separate standalone
  messages with no buttons and no screen refresh after them.
- **Media and long-text submissions** — builds and questions accept
  text, photo, document or video: caption on the media, or media
  first and the explanation as the next message. Stickers, voice
  and the rest are refused with a clear message while intake stays
  open. Long text up to a full Telegram message is accepted and
  never silently truncated: the control card IS the media message,
  caption overflow continues with the full text and buttons on the
  last part, and resolving deletes every part.
- **Control dashboard** — one message edited in place: pending
  question/build counts, last-24h spam/reports, cleaner/anti-spam
  state, and 📥 در انتظارها / 📊 آمار / ⚙️ تنظیمات buttons. Cards
  arrive below it.
- **Sectioned archive** — records land in forum topics the bot
  creates itself (🚀 ساخته‌ها / 🆘 سؤال‌ها / 🛡 گزارش‌ها /
  📊 آمار). Each record preserves everything: full text, the media
  itself, author, dates, outcome, answer text and media, and the
  channel/group link. Without topics, records fall back to General
  with a section hashtag header — never lost.
- **Questions are answered, not approved** — a member asks in the
  bot's private chat; the card in «اتاق فرمان» offers
  ✍️ جواب بده (send the answer right there — text, photo, document
  or video; it goes privately to the asker quoting the question,
  full Q&A recorded in the archive),
  📣 انتشار در بحث و کمک (post it to the discussion group with
  `#کمک` so members answer; asker gets the link), or ❌ بستن.
- **Builds are published** — the card offers ✅ انتشار در کانال
  (`#ساخته_من`, author credit, archive record, member notified,
  card deleted), ✍️ پیام به سازنده (private message to the maker;
  the build stays pending so publish/reject still work), or ❌ رد.
  One pending submission per member with a daily cap (the owner is
  exempt, so he can test his own bot).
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
  (members, submissions, spam, reports, ideas — with a button to
  snapshot it into the archive), `/idea <text>` (idea bank).
  Anything the owner sends or forwards in the archive group is
  stored there tagged `#ایده`. Report cards offer 🗑 حذف و بن
  (delete + ban) and repeat-offender alerts offer a ban button.
- **Member menu** — `/start` shows the five shelves (`#یاد_بگیر`,
  `#بساز`, `#ابزار`, `#کمک`, `#ساخته_من`) and installs the
  persistent keyboard; rules and links (site, GitHub, Gists) open
  from it.

## Setup (owner steps)

1. **Rename the two private groups**: old DB group → `اتاق فرمان`,
   old receipts group → `آرشیو`. Only you and the bot inside each.
2. **Bot admin rights**:
   - Channel: admin with **post messages** (to publish builds).
   - «بحث و کمک»: admin with **delete messages** and **ban users**
     (cleaner, anti-spam, delete-and-ban).
   - «اتاق فرمان»: admin with **delete messages**.
   - «آرشیو»: admin with **delete messages** and **manage topics**
     so the bot can create the archive sections.
3. **Privacy mode off**: in BotFather → your bot → Bot Settings →
   Group Privacy → **Turn off**. Without this the bot cannot see
   ordinary group messages, so anti-spam and `/report` will not
   work (service messages and commands still arrive).
4. **Turn on archive Topics**: in «آرشیو» → group settings →
   **Topics** on, and give the bot the manage-topics admin right.
   The bot creates the four topics itself (🚀 ساخته‌ها,
   🆘 سؤال‌ها, 🛡 گزارش‌ها, 📊 آمار) — do not create them manually.
   If Topics stay off, records land in General with a section
   hashtag header and nothing is lost.
5. **Config**: keep your existing `tgcloud/lib/config.js` values —
   `OWNER_TELEGRAM_ID`, `CHANNEL_ID`, `GROUP_ID`, `DB_GROUP_ID`
   (now the control group), `RECEIPTS_GROUP_ID` (now the archive),
   `CHANNEL_URL`, `GROUP_URL`. No new key is required; the old
   `CARD_NUMBER` / `GITHUB_USER` / `SOCIALS` keys are ignored and
   can be deleted. Never commit real IDs or tokens.
6. **Deploy**:
   ```sh
   git pull
   npx tgcloud push --force
   npx tgcloud migrate
   ```
   `migrate` adds the new columns (v3.2.0 adds
   `submissions.media_type` and `media_file_id`). The old
   file-library tables stay in the database, unused and harmless.

## Test checklist (after deploy)

- [ ] `/start` sends one welcome with the persistent keyboard;
      rules/links/submit edit the section message, the welcome
      never reappears, 🏠 بازگشت shows the short menu.
- [ ] Submit a text build → separate confirmation, dashboard +
      card in «اتاق فرمان»; publish → `#ساخته_من` post in the
      channel, full record with link in the 🚀 ساخته‌ها archive
      topic, card gone, separate notification, no welcome resend.
- [ ] Ask a question with a photo + caption → the card is the
      photo; ✍️ جواب بده and answer with a photo → asker gets the
      answer photo separately, full Q&A in the 🆘 سؤال‌ها topic.
- [ ] Send a document without a caption → bot asks for the
      explanation; send it → combined submission. Send a sticker →
      "not accepted" message, intake still open.
- [ ] Ask a very long question → multi-part card, buttons on the
      last part; after the decision all parts are gone and the
      full text is in the archive.
- [ ] Publish another question with 📣 → `#کمک` in «بحث و کمک»,
      link sent to the asker. Close a third.
- [ ] The control dashboard is one message; pending/stats/settings
      buttons edit it and counts stay fresh.
- [ ] A new account joins «بحث و کمک» → no "joined" line stays.
- [ ] That new account posts a link → message deleted, record in
      the 🛡 گزارش‌ها topic, nothing in «اتاق فرمان».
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
