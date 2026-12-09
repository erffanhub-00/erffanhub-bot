// Cloudflare Worker cron: once a minute, call the bot's cleanup
// endpoint with the owner's signed Telegram init data, so
// self-deleting messages are swept on a real timer instead of only
// on the next user interaction.
//
// How it works: Telegram's own Mini App SDK calls endpoints with
// `Authorization: TMA <base64(initData)>`, where initData is the
// Telegram WebApp init data (user + auth_date + HMAC-SHA256 hash,
// signed with the bot token). This Worker builds exactly that — it
// is the owner's own bot token, used to call the owner's own
// endpoint. The platform verifies the signature before the endpoint
// runs; if it ever rejects the call (401), the lazy sweep inside the
// bot (on every incoming update) still cleans up — nothing breaks.
//
// Deploy:
//   cd cleanup-worker
//   npx wrangler login
//   npx wrangler secret put BOT_TOKEN   # the bot API token from BotFather (NOT the tgcloud CLI token)
//   npx wrangler secret put OWNER_ID    # your Telegram user id (same as
//                                       # OWNER_TELEGRAM_ID in the local,
//                                       # uncommitted tgcloud/lib/config.js)
//   npx wrangler secret put APP_URL     # https://app<id>.tgcloud.ai
//   npx wrangler deploy
// Real values live only as Worker secrets/vars set at deploy time —
// wrangler.toml keeps placeholders, nothing real is committed.
//
// The Worker is scheduled-only: HTTP requests never trigger a sweep
// and get a generic 404. Verify with the live logs instead:
// npx wrangler tail. A 401 in the log means the platform refused
// the signed call; the bot's lazy cleanup still applies.

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runCleanup(env));
  },
  // Scheduled-only, fail closed: knowing the Worker URL must never
  // let anyone trigger a sweep. Every HTTP request gets the same
  // generic response and runs nothing.
  async fetch() {
    return new Response('not found', { status: 404 });
  },
};

async function runCleanup(env) {
  // Fail closed when unconfigured: placeholder OWNER_ID (0), a
  // missing token or a missing app URL means no call is made.
  if (!env?.BOT_TOKEN || !env?.APP_URL || !Number(env?.OWNER_ID)) {
    console.log('cleanup skipped: not configured');
    return { status: 0 };
  }
  try {
    const initData = await buildInitData(env);
    const res = await fetch(`${env.APP_URL}/api/cleanup`, {
      method: 'POST',
      headers: {
        Authorization: 'TMA ' + btoa(initData),
        'Content-Type': 'application/json',
      },
      body: '{}',
    });
    // Log the status only — never the response body.
    console.log('cleanup', res.status);
    return { status: res.status };
  } catch {
    console.log('cleanup failed');
    return { status: 0 };
  }
}

// Build Telegram WebApp init data for the owner and sign it the way
// Telegram does: HMAC-SHA256 over the data-check-string (fields
// sorted alphabetically, `key=value` joined with `\n`) with the key
// SHA256(bot_token). auth_date is fresh every call.
async function buildInitData(env) {
  const user = JSON.stringify({
    id: Number(env.OWNER_ID),
    first_name: 'Owner',
  });
  const authDate = Math.floor(Date.now() / 1000);
  const pairs = [
    ['auth_date', String(authDate)],
    ['user', user],
  ].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const checkString = pairs.map(([k, v]) => `${k}=${v}`).join('\n');
  const tokenHash = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(env.BOT_TOKEN),
  );
  const key = await crypto.subtle.importKey(
    'raw',
    tokenHash,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(checkString),
  );
  const hash = [...new Uint8Array(sig)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return new URLSearchParams({ user, auth_date: String(authDate), hash }).toString();
}
