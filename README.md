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

- **Clean message management** — the private chat is ONE screen
  message edited in place (menu, rules, links, prompts, status);
  navigation never stacks new messages, and the member's own
  command/submission messages are deleted. Notifications to the
  member (answer, published, closed, rejected, owner message)
  arrive as separate standalone messages with no buttons — they
  never overwrite the screen, which is refreshed below them.
  Owner tools in the control group share one edited message;
  re-sending a card deletes the old card first.
- **Questions are answered, not approved** — a member asks in the
  bot's private chat; the card in «اتاق فرمان» offers
  ✍️ جواب بده (write the answer right there; it is sent privately
  to the asker quoting the question, Q&A recorded in the archive),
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
- **Owner tools (control group only)** — `/pending` (review queue),
  `/settings` (cleaner / anti-spam toggles, banned words via
  `/banword` and `/unbanword`), `/stats` (members, submissions,
  spam, reports, ideas — with a button to snapshot it into the
  archive), `/idea <text>` (idea bank). Anything the owner sends or
  forwards in the archive group is stored there tagged `#ایده`.
- **Member menu** — `/start` shows the five shelves (`#یاد_بگیر`,
  `#بساز`, `#ابزار`, `#کمک`, `#ساخته_من`), rules, and links to the
  site, GitHub and Gists.

## Setup (owner steps)

1. **Rename the two private groups**: old DB group → `اتاق فرمان`,
   old receipts group → `آرشیو`. Only you and the bot inside each.
2. **Bot admin rights**:
   - Channel: admin with **post messages** (to publish builds).
   - «بحث و کمک»: admin with **delete messages** (cleaner +
     anti-spam).
   - «اتاق فرمان» and «آرشیو»: admin with **delete messages**
     (inbox-zero cleanup and idea-bank tidying).
3. **Privacy mode off**: in BotFather → your bot → Bot Settings →
   Group Privacy → **Turn off**. Without this the bot cannot see
   ordinary group messages, so anti-spam and `/report` will not
   work (service messages and commands still arrive).
4. **Config**: keep your existing `tgcloud/lib/config.js` values —
   `OWNER_TELEGRAM_ID`, `CHANNEL_ID`, `GROUP_ID`, `DB_GROUP_ID`
   (now the control group), `RECEIPTS_GROUP_ID` (now the archive),
   `CHANNEL_URL`, `GROUP_URL`. No new key is required; the old
   `CARD_NUMBER` / `GITHUB_USER` / `SOCIALS` keys are ignored and
   can be deleted. Never commit real IDs or tokens.
5. **Deploy**:
   ```sh
   git pull
   npx tgcloud push
   npx tgcloud migrate
   ```
   `migrate` adds the new tables/columns (v3.1.0 adds
   `submissions.answer_text`). The old file-library tables stay in
   the database, unused and harmless.

## Test checklist (after deploy)

- [ ] `/start` shows the five shelves; tapping rules/links/submit
      edits the same message — nothing stacks up.
- [ ] Submit a build → card appears in «اتاق فرمان» only.
- [ ] Publish it → post in the channel with `#ساخته_من`, record
      with the post link in «آرشیو», card gone, member notified.
- [ ] Ask a question, tap ✍️ جواب بده, write the answer in
      «اتاق فرمان» → asker receives it privately quoting the
      question, Q&A in «آرشیو», card gone.
- [ ] Ask another, tap 📣 → question in «بحث و کمک» with `#کمک`,
      asker gets the link. Close a third → asker notified, one
      archive line.
- [ ] A new account joins «بحث و کمک» → no "joined" line stays.
- [ ] That new account posts a link → message deleted, log line in
      «آرشیو», nothing in «اتاق فرمان».
- [ ] Reply to a message with `/report` → report card in
      «اتاق فرمان»; delete it from there.
- [ ] `/settings`, `/stats`, `/pending` work in «اتاق فرمان» and
      nowhere else.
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
