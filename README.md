# Erffan Hub — Minimal Bot

[@erffanhubbot](https://t.me/erffanhubbot) on Telegram Serverless.
Since v4.0.0 (v4.1.0 adds force-join + group welcome) this bot does **less on purpose**: questions and
builds go to the **channel Direct Messages**, not to the bot.
The bot only does what channel DM cannot.

## What it does

- **Private chat** — one short welcome with link buttons:
  💬 message Erfan (channel DM), 📣 channel, 👥 discussion
  group, 🌐 site. The same single message is edited in place;
  nothing stacks, there is no intake.
- **«بحث و کمک» group guard** — deletes join/leave/service
  messages; silently removes new-member spam (links in the
  first day, flood, repeats, banned words); a repeat offender
  is auto-banned and Erfan gets one alert in his private chat
  with an undo button.
- **`/report`** — reply to a message with `/report` in the
  group; Erfan gets a compact alert in his private chat and can
  delete + ban or dismiss with one tap.
- **Force-join** (default on) — speaking in the group requires
  channel membership. A non-member's message is deleted with
  one notice + join button (never spammed, removed once they
  join). `/start` shows join buttons + ✅ recheck until the
  user is in both channel and group. Owner/admins exempt.
- **Group welcome** (default on) — one short welcome tagging
  each new member; the previous welcome is deleted, so only
  one is ever alive. Channel welcome is the existing pinned
  post — the bot never posts to the channel.
- **Owner commands** (private chat): `/status`,
  `/cleaner on|off`, `/antispam on|off`, `/forcejoin on|off`,
  `/welcome on|off`.

Removed in v4.0.0: build submissions, control room, archive,
dashboard, cards, stats — the channel DM replaced all of it.
The old private groups are no longer needed.

## Setup

1. Enable **Direct Messages** in the Erffan Hub channel
   settings, so 💬 پیام به عرفان works.
2. Make the bot admin in «بحث و کمک» with **delete messages**
   and **ban users** rights, and admin in the **channel** too
   (only so force-join can check membership; it never posts
   there). Turn **off** Telegram's own group **Welcome
   Message** — the bot sends its own, doubles are clutter.
3. Turn **Group Privacy off** for the bot in BotFather, so it
   can see ordinary group messages.
4. Fill `tgcloud/lib/config.js` locally (owner id, channel id,
   group id). The old `DB_GROUP_ID` / `RECEIPTS_GROUP_ID` keys
   are unused legacy — leave them as they are. Never commit
   real values.
5. Deploy: `git pull`, then `npx tgcloud push --force`.
   No `tgcloud migrate` needed for v4.1.0 (no schema change;
   old tables stay in the database, unused and harmless).

## Test checklist

- `/start` in private: one welcome, 💬 opens the channel DM.
  Send anything else: same message updates, nothing stacks.
- Join/leave the group with a test account: service message
  disappears.
- New member posts a link or a banned word: silently deleted.
- Reply `/report` to a message: alert arrives in Erfan's
  private chat; 🗑 deletes + bans, ✅ dismisses; alert
  disappears either way.
- Non-channel-member speaks in the group: message deleted,
  one join notice; after joining the channel they can speak
  and the notice disappears.
- New member joins: one bot welcome; next join replaces it.
- `/status` and the toggles in Erfan's private chat update
  the same message.

## Develop

```sh
npm test      # node --test "test/*.test.js"
npm run check # node --check on every source file
```

## Me

- 🌐 Site: https://website-erffan.erffanhub.workers.dev
- 📣 Channel: https://t.me/erffan_hub
- 🐙 GitHub: https://github.com/erffanhub-00
