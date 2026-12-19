# erffanhub-bot

Start-only Telegram bot for [Erffan Hub](https://t.me/erffan_hub),
running on Telegram Serverless.

It does one thing: in private chat, `/start` (or any message)
shows one welcome message with buttons to the channel Direct
Messages, the channel, the discussion group and the site.
Questions and builds go to the channel Direct Messages — the bot
is only a signpost. It ignores groups and channels completely
and needs no admin rights anywhere.

## Deploy

1. Enable **Direct Messages** on the channel.
2. `git pull`
3. `npx tgcloud push --force`
4. One-time cleanup: `npx tgcloud migrate` and confirm each
   warning drop of the deprecated legacy tables; only the
   `settings` table remains.

Optional links live in `tgcloud/lib/config.js`
(`CHANNEL_URL`, `GROUP_URL`, `SITE_URL`); empty means defaults.

## Test

```sh
npm test
npm run check
```

## Me

- GitHub: https://github.com/erffanhub-00
- Telegram: https://t.me/erffan_hub
