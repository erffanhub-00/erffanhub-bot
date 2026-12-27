![Erffan Hub Bot](assets/banner-jellykit.svg)

# Erffan Hub Bot

> [فارسی](README_fa.md)

The Telegram bot of [Erffan Hub](https://t.me/erffan_hub), running on
Telegram Serverless. It does exactly one thing, and does it cleanly.

## What it does

Send `/start` — or anything else — in a private chat and the bot
answers with one welcome message. Its buttons are colored
rich-message buttons living inside the message bubble itself
(Bot API 10.3), with a classic inline keyboard as automatic
fallback if Telegram ever rejects the rich form:

- 💬 **پیام به عرفان** — opens the channel's Direct Messages, where
  questions and builds actually go
- 📣 **کانال** — the Erffan Hub channel
- 👥 **بحث و کمک** — the discussion group
- 🌐 **سایت** — my site

That is all. No menus to get lost in, no forms, no database of
people. The welcome is a single live message: send something again
and the same message is refreshed in place instead of stacking a new
one under it, and your own message is removed so the chat stays
tidy. Messages in the group or channel are ignored completely — the
bot never posts there and needs no admin rights anywhere.

## How it works

- `tgcloud/handlers/` — thin wiring from the platform `sdk` into
  the bot logic.
- `tgcloud/lib/flow.js` — all the logic, dependency-injected and
  tested with fakes.
- `tgcloud/lib/pure.js` — welcome text and link resolution.
- `tgcloud/lib/keyboards.js` — the welcome buttons.
- `tgcloud/lib/rich-buttons.js` — the small rich-buttons helper:
  colored in-bubble buttons (URL / callback / copy / disabled),
  send/edit with inline-keyboard fallback, no dependencies.
- `tgcloud/lib/store.js` + `tgcloud/schema.js` — one small
  `settings` table that remembers each user's live welcome message
  id. Nothing else is stored.
- `test/` — tests for the flow and the pure helpers.

## Config

Only three links are read from `tgcloud/lib/config.js`, and all of
them are optional — empty or missing means the Erffan Hub defaults:

- `CHANNEL_URL` — channel link; the 💬 button is derived from it
  (`?direct`).
- `GROUP_URL` — discussion group link.
- `SITE_URL` — site link; set it to `''` to hide the 🌐 button.

## Deploy

1. Enable **Direct Messages** on the channel, so the 💬 button
   works. Nothing else: no admin rights, no BotFather changes.
2. Deploy:

   ```powershell
   git pull
   npx tgcloud push --force
   ```

   No migration is needed; the database is just the `settings`
   table.
3. `/start` the bot: one welcome with buttons. Send another
   message: the same welcome, refreshed — no stack.

## Development

```sh
npm test
npm run check
```

## License

[MIT](LICENSE)

---

## Me
[![Telegram](https://img.shields.io/badge/Telegram-erffan__hub-blue?style=for-the-badge&logo=telegram)](https://t.me/erffan_hub)
[![Twitter](https://img.shields.io/badge/Twitter-@Erffanhub__00-000000?style=for-the-badge&logo=x&logoColor=white)](https://x.com/Erffanhub_00)
[![Gist](https://img.shields.io/badge/Gist-Profile-000000?style=for-the-badge&logo=github)](https://gist.github.com/erffanhub-00)
[![Github](https://img.shields.io/badge/Github-Profile-000000?style=for-the-badge&logo=github)](https://github.com/erffanhub-00)
