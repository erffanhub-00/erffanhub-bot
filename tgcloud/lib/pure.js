// Pure helpers with no 'sdk' import, so they can be tested under
// plain Node.

// How long a delivered file stays in the chat (seconds) and how
// long a one-off notice stays (seconds). Telegram Serverless has no
// timer, so expiry is enforced lazily: every incoming update deletes
// the rows whose time has come.
export const FILE_TTL_SEC = 60;
export const NOTICE_TTL_SEC = 20;

// Rows of the expiring_messages table whose delete_at has passed.
// `rows` carry { delete_at } in epoch milliseconds.
export function expiredRows(rows, nowMs) {
  const now = Number(nowMs) || 0;
  return (Array.isArray(rows) ? rows : []).filter(
    (r) => Number(r.delete_at) <= now,
  );
}

// Unique user ids that downloaded a file (any version), newest
// download first. `rows` are download rows { file_id, user_id,
// downloaded_at }.
export function fileDownloaders(rows, fileId) {
  const seen = new Set();
  const out = [];
  const list = (Array.isArray(rows) ? rows : [])
    .filter((r) => r.file_id === fileId && r.user_id)
    .sort((a, b) => (Number(b.downloaded_at) || 0) - (Number(a.downloaded_at) || 0));
  for (const r of list) {
    const id = Number(r.user_id);
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

// Pagination over an in-memory list (1-based page numbers in the UI,
// 0-based in code). Returns the slice for the page plus totals, with
// the page clamped into range.
export function paginate(items, page, perPage) {
  const list = Array.isArray(items) ? items : [];
  const size = Math.max(1, perPage | 0 || 1);
  const totalPages = Math.max(1, Math.ceil(list.length / size));
  const safePage = Math.min(Math.max(0, page | 0 || 0), totalPages - 1);
  const start = safePage * size;
  return {
    pageItems: list.slice(start, start + size),
    page: safePage,
    totalPages,
    total: list.length,
  };
}

// Format a Toman amount: 12000 -> '۱۲٬۰۰۰ تومان'. 0 -> '۰ تومان'.
export function formatToman(amount) {
  const n = Number(amount) || 0;
  return `${new Intl.NumberFormat('fa-IR').format(n)} تومان`;
}

// Parse a Toman amount from user text: Persian/Arabic digits, commas,
// spaces and a «تومان» suffix are tolerated. Returns the integer or
// null when invalid. allowZero permits 0 (a free price); otherwise
// the amount must be above 0. Amounts above 1,000,000,000 are
// rejected.
export function parseAmount(text, allowZero = false) {
  const cleaned = normalizeDigits(String(text ?? '')).replace(/[^\d]/g, '');
  if (!cleaned) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || !Number.isInteger(n)) return null;
  if (n < 0 || n > 1000000000) return null;
  if (n === 0 && !allowZero) return null;
  return n;
}

// A file is premium when it has a price above zero (Toman).
export function isPremiumFile(file) {
  return (Number(file?.price) || 0) > 0;
}

// True when the wallet balance covers the price.
export function canAfford(balance, price) {
  return (Number(balance) || 0) >= (Number(price) || 0);
}

// Search wallet transactions by username, user id, kind, status or
// file id. Empty query matches nothing; matching is a
// case-insensitive substring, same as searchUsers/searchFiles.
export function searchTransactions(rows, query) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return [];
  const list = Array.isArray(rows) ? rows : [];
  return list.filter((t) => {
    const hay = [String(t.user_id ?? ''), t.username || '', t.kind || '', t.status || '', t.file_id || '']
      .join(' ')
      .toLowerCase();
    return hay.includes(q);
  });
}

// Search users by name, username or id. `users` rows carry
// { user_id, username, first_name, last_name }. Empty query matches
// nothing; matching is a case-insensitive substring.
export function searchUsers(userRows, query) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return [];
  const list = Array.isArray(userRows) ? userRows : [];
  return list.filter((u) => {
    const hay = [
      String(u.user_id ?? ''),
      u.username || '',
      [u.first_name, u.last_name].filter(Boolean).join(' '),
    ]
      .join(' ')
      .toLowerCase();
    return hay.includes(q);
  });
}

// Human-readable byte size, Persian units.
export function formatBytes(size) {
  if (size === null || size === undefined || size === '') return '—';
  const n = Number(size);
  if (!Number.isFinite(n) || n < 0) return '—';
  if (n < 1024) return `${n} بایت`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} کیلوبایت`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} مگابایت`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} گیگابایت`;
}

// Next library id from the current counter value (0 = none yet):
// 0 -> F001, 7 -> F008. Pads to 3 digits, grows past F999 naturally.
export function nextFileId(counter) {
  const n = (Number(counter) || 0) + 1;
  return 'F' + String(n).padStart(3, '0');
}

// Convert Persian (۰-۹) and Arabic (٠-٩) digits to ASCII digits.
export function normalizeDigits(text) {
  return String(text ?? '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

// Parse a file id from user text: "F001", "f12", "/get F003" (Persian
// digits work too: "F۲۵"). File ids are always auto-sequential — the
// bot never asks for a number. Returns the normalized id or null.
export function parseFileId(text) {
  const normalized = normalizeDigits(text);
  const m = /F(\d{1,6})/i.exec(normalized);
  if (!m) return null;
  return 'F' + String(Number(m[1])).padStart(3, '0');
}

// Split the owner's title/description message: first line is the
// title, the rest is the description. Returns { title, description }.
export function parseTitleDescription(text) {
  const lines = String(text ?? '').split('\n');
  const title = (lines[0] || '').trim();
  const description = lines.slice(1).join('\n').trim();
  return { title, description: description || null };
}

// Group files by category: [{ name, count }], most files first, then
// by name. Missing category reads as «سایر».
export function groupCategories(fileRows) {
  const counts = {};
  for (const f of Array.isArray(fileRows) ? fileRows : []) {
    const name = (f.category || 'سایر').trim() || 'سایر';
    counts[name] = (counts[name] || 0) + 1;
  }
  return Object.entries(counts)
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'fa'));
}

// Category options for the owner's ingest prompt: existing categories
// (most files first) with «سایر» appended when it is not among them.
export function categoryOptions(fileRows) {
  const names = groupCategories(fileRows).map((g) => g.name);
  if (!names.includes('سایر')) names.push('سایر');
  return names;
}

// True when the bot should offer the optional phone share before a
// download: the user has never shared a phone. The phone is optional
// — delivery never waits for it.
export function needsPhonePrompt(userRow) {
  return !userRow || !userRow.phone;
}

// Extract the file metadata Telegram already gives us from an incoming
// message. Returns null when the message carries no file. The result is
// a part descriptor ready for the file_parts table — the owner is never
// asked for any of this. Photo takes the largest size (best quality).
export function extractFileMeta(message) {
  if (!message || typeof message !== 'object') return null;
  const date = message.date ? Number(message.date) * 1000 : Date.now();
  const base = { date, db_message_id: message.message_id ?? null };
  if (message.document) {
    const d = message.document;
    return {
      ...base,
      kind: 'document',
      tg_file_id: d.file_id,
      tg_unique_id: d.file_unique_id || null,
      file_name: d.file_name || null,
      mime: d.mime_type || null,
      size: typeof d.file_size === 'number' ? d.file_size : null,
      width: null,
      height: null,
      duration: null,
    };
  }
  if (Array.isArray(message.photo) && message.photo.length > 0) {
    const sizes = [...message.photo].sort(
      (a, b) => (b.file_size || 0) - (a.file_size || 0),
    );
    const p = sizes[0];
    return {
      ...base,
      kind: 'photo',
      tg_file_id: p.file_id,
      tg_unique_id: p.file_unique_id || null,
      file_name: `photo_${p.file_unique_id || 'file'}.jpg`,
      mime: 'image/jpeg',
      size: typeof p.file_size === 'number' ? p.file_size : null,
      width: p.width ?? null,
      height: p.height ?? null,
      duration: null,
    };
  }
  if (message.video) {
    const v = message.video;
    return {
      ...base,
      kind: 'video',
      tg_file_id: v.file_id,
      tg_unique_id: v.file_unique_id || null,
      file_name: v.file_name || `video_${v.file_unique_id || 'file'}.mp4`,
      mime: v.mime_type || 'video/mp4',
      size: typeof v.file_size === 'number' ? v.file_size : null,
      width: v.width ?? null,
      height: v.height ?? null,
      duration: typeof v.duration === 'number' ? v.duration : null,
    };
  }
  if (message.audio) {
    const a = message.audio;
    return {
      ...base,
      kind: 'audio',
      tg_file_id: a.file_id,
      tg_unique_id: a.file_unique_id || null,
      file_name: a.file_name || `audio_${a.file_unique_id || 'file'}.mp3`,
      mime: a.mime_type || 'audio/mpeg',
      size: typeof a.file_size === 'number' ? a.file_size : null,
      width: null,
      height: null,
      duration: typeof a.duration === 'number' ? a.duration : null,
    };
  }
  if (message.voice) {
    const v = message.voice;
    return {
      ...base,
      kind: 'voice',
      tg_file_id: v.file_id,
      tg_unique_id: v.file_unique_id || null,
      file_name: `voice_${v.file_unique_id || 'file'}.ogg`,
      mime: v.mime_type || 'audio/ogg',
      size: typeof v.file_size === 'number' ? v.file_size : null,
      width: null,
      height: null,
      duration: typeof v.duration === 'number' ? v.duration : null,
    };
  }
  if (message.animation) {
    const a = message.animation;
    return {
      ...base,
      kind: 'document',
      tg_file_id: a.file_id,
      tg_unique_id: a.file_unique_id || null,
      file_name: a.file_name || `animation_${a.file_unique_id || 'file'}.mp4`,
      mime: a.mime_type || 'video/mp4',
      size: typeof a.file_size === 'number' ? a.file_size : null,
      width: a.width ?? null,
      height: a.height ?? null,
      duration: typeof a.duration === 'number' ? a.duration : null,
    };
  }
  return null;
}

// Search files by name: case-insensitive substring over title,
// description, category and every part file name. `file` carries
// { title, description, category, fileNames: [] }. Empty query
// matches nothing.
export function searchFiles(files, query) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return [];
  const list = Array.isArray(files) ? files : [];
  return list.filter((f) => {
    const hay = [
      f.title || '',
      f.description || '',
      f.category || '',
      ...(Array.isArray(f.fileNames) ? f.fileNames : []),
    ]
      .join(' ')
      .toLowerCase();
    return hay.includes(q);
  });
}

// Map a getChatMember status to force-join membership. creator /
// administrator / member / restricted are members; left / kicked are
// not. Unknown statuses are treated as not a member (fail closed).
export function isMemberStatus(status) {
  return (
    status === 'creator' ||
    status === 'administrator' ||
    status === 'member' ||
    status === 'restricted'
  );
}

// Build the users-table row from a Telegram `from` object (everything
// Telegram already provides — never anything the user was asked for).
// `existing` is the stored row or null; `nowMs` is the interaction
// time. first_seen is set once and never overwritten; is_member is
// only overwritten when a fresh value is given (null keeps the old).
export function buildUserRow(from, existing, nowMs, isMember) {
  const now = Number(nowMs) || Date.now();
  const base = existing || {};
  return {
    user_id: from?.id ?? base.user_id,
    username: from?.username ?? base.username ?? null,
    first_name: from?.first_name ?? base.first_name ?? null,
    last_name: from?.last_name ?? base.last_name ?? null,
    language_code: from?.language_code ?? base.language_code ?? null,
    is_premium: from?.is_premium ? 1 : 0,
    // The phone is only ever set from a shared contact (see
    // setUserPhone); an interaction never clears it.
    phone: base.phone ?? null,
    // The wallet balance is only ever changed by wallet operations
    // (top-up / purchase); an interaction never touches it.
    balance: base.balance ?? 0,
    first_seen: base.first_seen ?? now,
    last_seen: now,
    is_member:
      isMember === null || isMember === undefined ? (base.is_member ?? null) : isMember ? 1 : 0,
  };
}

// Aggregate download rows into per-file counts: { fileId: { count,
// lastAt } }. Rows are { file_id, downloaded_at }.
export function aggregateDownloads(rows) {
  const out = {};
  for (const r of Array.isArray(rows) ? rows : []) {
    const id = r.file_id;
    if (!id) continue;
    const at = Number(r.downloaded_at) || 0;
    if (!out[id]) out[id] = { count: 0, lastAt: 0 };
    out[id].count += 1;
    if (at > out[id].lastAt) out[id].lastAt = at;
  }
  return out;
}

// Count users whose first_seen is within the last `windowMs` before
// `nowMs` (e.g. 24h / 7d for "new users").
export function countNewUsers(userRows, nowMs, windowMs) {
  const cutoff = nowMs - windowMs;
  return (Array.isArray(userRows) ? userRows : []).filter(
    (u) => Number(u.first_seen) >= cutoff,
  ).length;
}

// Parse a GitHub /users/:user/repos response: drop forks, newest
// first, keep only what the projects screen shows.
export function parseGitHubRepos(json) {
  const list = Array.isArray(json) ? json : [];
  return list
    .filter((r) => r && !r.fork)
    .map((r) => ({
      name: r.name || '',
      description: r.description || null,
      language: r.language || null,
      stars: typeof r.stargazers_count === 'number' ? r.stargazers_count : 0,
      url: r.html_url || '',
      updated_at: r.updated_at || null,
    }))
    .sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
}

// --- Abuse limits (per user, stored as settings timestamps) ---
export const SUPPORT_COOLDOWN_MS = 60 * 1000;
export const SEARCH_COOLDOWN_MS = 3 * 1000;
export const MAX_PENDING_RECEIPTS = 3;
export const GITHUB_CACHE_TTL_MS = 10 * 60 * 1000;
export const GITHUB_REFRESH_MIN_MS = 60 * 1000;

// Milliseconds left in a cooldown started at lastAt (0 = allowed).
export function cooldownRemainingMs(lastAt, nowMs, cooldownMs) {
  const last = Number(lastAt) || 0;
  if (!last) return 0;
  return Math.max(0, last + (Number(cooldownMs) || 0) - (Number(nowMs) || 0));
}

export function countPendingReceipts(rows, userId) {
  return (Array.isArray(rows) ? rows : []).filter(
    (r) => r.status === 'pending' && Number(r.user_id) === Number(userId),
  ).length;
}

// True when the cached GitHub list is young enough to serve as-is.
// A forced refresh still respects the shorter minimum interval, so
// tapping refresh cannot burn the GitHub rate limit.
export function githubCacheUsable(fetchedAt, nowMs, forceRefresh) {
  const fetched = Number(fetchedAt) || 0;
  if (!fetched) return false;
  const age = (Number(nowMs) || 0) - fetched;
  if (age < 0) return true;
  return age < (forceRefresh ? GITHUB_REFRESH_MIN_MS : GITHUB_CACHE_TTL_MS);
}

// --- Atomic-update result handling ---
// A conditional UPDATE (WHERE status='pending', WHERE balance>=price)
// is the claim: exactly one concurrent caller changes one row. The
// platform follows Drizzle, so .returning() yields the changed rows;
// .run() results carry the count in one of these shapes. Returns the
// changed-row count, or null when the result does not report it.
export function runChanges(result) {
  if (Array.isArray(result)) return result.length;
  const candidates = [
    result?.changes,
    result?.rowsAffected,
    result?.meta?.changes,
    result?.meta?.rows_written,
  ];
  for (const c of candidates) {
    if (typeof c === 'number' && Number.isFinite(c)) return c;
  }
  return null;
}

// Settle a receipt exactly once: claim() performs the conditional
// pending -> approved/rejected update and resolves true only for the
// caller that changed the row. Only that caller may credit. If the
// credit fails, onCreditError() reverts the claim to pending so the
// owner can retry instead of the receipt being approved unpaid.
export async function settleReceiptOnce({ approve, claim, credit, onCreditError }) {
  const claimed = await claim(approve ? 'approved' : 'rejected');
  if (!claimed) return { status: 'already' };
  if (!approve) return { status: 'rejected' };
  try {
    const balance = await credit();
    return { status: 'approved', balance };
  } catch (err) {
    if (onCreditError) {
      try {
        await onCreditError();
      } catch {
        // The claim stays approved; the owner fixes the balance by hand.
      }
    }
    throw err;
  }
}

// --- Purchase claim state machine ---
// One settings row per user/file/version records the attempt:
// charging -> charged -> delivered, or charged -> refunding ->
// credited -> refunded when delivery fails. A fresh claim blocks a
// second charge (double tap); a delivered claim re-delivers free for
// a short window (the file message self-deletes after 60s); a stale
// charged claim (crash after debit) retries delivery without
// charging again; a refunded/failed/stale claim may be reclaimed.
export const PURCHASE_CLAIM_FRESH_MS = 60 * 1000;
export const PURCHASE_REDELIVER_MS = 10 * 60 * 1000;

export function purchaseClaimDecision(claim, nowMs) {
  if (!claim || typeof claim !== 'object') return 'claim';
  const age = (Number(nowMs) || 0) - (Number(claim.at) || 0);
  switch (claim.state) {
    case 'delivered':
      return age < PURCHASE_REDELIVER_MS ? 'already_paid' : 'claim';
    case 'charging':
    case 'refunding':
      return age < PURCHASE_CLAIM_FRESH_MS ? 'in_progress' : 'claim';
    case 'charged':
      return age < PURCHASE_CLAIM_FRESH_MS ? 'in_progress' : 'retry_delivery';
    case 'credited':
      return 'finish_refund';
    default:
      return 'claim';
  }
}

// Charge, deliver, and reverse the charge automatically when
// delivery fails. debit() resolves { ok, balance } or
// { error: 'insufficient', balance, missing }; deliver() resolves
// { ok } or { error }; refund() credits the price back and records
// the reversal. The refund runs at most once per attempt, so a
// retry after a failure charges exactly once net.
export async function chargeDeliverOrRefund({ debit, deliver, refund }) {
  const bought = await debit();
  if (!bought?.ok) return { ...bought, delivered: false };
  let done;
  try {
    done = await deliver();
  } catch (err) {
    done = { error: err?.message || 'delivery failed' };
  }
  if (!done?.error) return { ok: true, delivered: true, balance: bought.balance };
  const balance = await refund();
  return {
    error: 'delivery_failed',
    deliveryError: done.error,
    delivered: false,
    refunded: true,
    balance,
  };
}

// --- Backup minimization ---
// The owner backup is an allowlist, not a full dump: phone numbers,
// pending/screen/rate settings, receipt file ids, private group
// message ids, the GitHub cache and expiring-message rows never
// leave the database in a backup file.
const BACKUP_FIELDS = {
  files: ['id', 'title', 'description', 'category', 'price', 'version', 'kind', 'size_total', 'parts_count', 'downloads', 'created_at', 'updated_at'],
  file_parts: ['id', 'file_id', 'version', 'part_no', 'tg_file_id', 'tg_unique_id', 'file_name', 'mime', 'size', 'width', 'height', 'duration'],
  file_versions: ['id', 'file_id', 'version', 'title', 'description', 'created_at'],
  downloads: ['id', 'file_id', 'version', 'user_id', 'username', 'downloaded_at'],
  users: ['user_id', 'username', 'first_name', 'last_name', 'language_code', 'is_premium', 'balance', 'first_seen', 'last_seen', 'is_member'],
  wallet_transactions: ['id', 'user_id', 'username', 'kind', 'amount', 'file_id', 'status', 'receipt_message_id', 'created_at', 'decided_at'],
  support_messages: ['id', 'user_id', 'username', 'kind', 'text', 'answered', 'created_at'],
};

export function minimizeBackup(tables) {
  const out = {};
  const settingsRows = Array.isArray(tables?.settings) ? tables.settings : [];
  out.settings = settingsRows
    .filter((r) => r?.key === 'file_counter')
    .map((r) => ({ key: r.key, value: r.value ?? null }));
  for (const [table, fields] of Object.entries(BACKUP_FIELDS)) {
    const rows = Array.isArray(tables?.[table]) ? tables[table] : [];
    out[table] = rows.map((row) => {
      const picked = {};
      for (const field of fields) picked[field] = row?.[field] ?? null;
      return picked;
    });
  }
  return out;
}
