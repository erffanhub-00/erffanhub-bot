# erffanhub-cleanup — the timer for the file-library bot

Telegram Serverless has no timer or cron, so the bot deletes
self-deleting messages (files after 60s, notices after 20s) lazily —
on the next use of the bot. This tiny Cloudflare Worker adds a real
timer: once a minute it calls the bot's `cleanup` endpoint with the
owner's signed Telegram init data, exactly the way the Mini App SDK
does (`Authorization: TMA <base64(initData)>`). The platform verifies
the signature before the endpoint runs.

If the platform ever refuses the signed call (401), nothing breaks:
the bot's lazy sweep still cleans up on the next use. The cron only
makes deletion punctual.

## Deploy

```sh
cd cleanup-worker
npx wrangler login
npx wrangler secret put BOT_TOKEN   # the bot API token from BotFather (NOT the tgcloud CLI token)
npx wrangler secret put OWNER_ID    # your Telegram user id (same as
                                    # OWNER_TELEGRAM_ID in the local,
                                    # uncommitted tgcloud/lib/config.js)
npx wrangler secret put APP_URL     # https://app<id>.tgcloud.ai
npx wrangler deploy
```

Real values live only as Worker secrets set at deploy time —
`wrangler.toml` keeps placeholders and nothing real is committed.
While `OWNER_ID` is unset or `0`, the Worker fails closed and calls
nothing.

Workers Free covers this (one request a minute, no card needed).

## Verify

The Worker is scheduled-only: opening its URL never triggers a
sweep and returns a generic `404`. Watch the live logs instead:

```sh
npx wrangler tail
```

Then test for real: download a file in the bot, wait 2 minutes
**without touching the bot** — if the file is gone, the timer works.
If it is still there, check `wrangler tail` for a 401: the platform
refused the signed call and the lazy cleanup is doing the job
instead (the file disappears on the next use of the bot).
