// Security regression tests: atomic wallet settlement, purchase
// refund/retry, rate limits, backup minimization and placeholder
// config. The store/library modules import the platform 'sdk', so
// the orchestration lives in lib/pure.js with injected operations
// and is exercised here against fakes that mimic the conditional
// UPDATE semantics (exactly one concurrent caller changes the row).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  runChanges,
  settleReceiptOnce,
  chargeDeliverOrRefund,
  purchaseClaimDecision,
  cooldownRemainingMs,
  countPendingReceipts,
  githubCacheUsable,
  minimizeBackup,
  MAX_PENDING_RECEIPTS,
} from '../tgcloud/lib/pure.js';
import * as config from '../tgcloud/lib/config.js';

const tick = () => new Promise((resolve) => setImmediate(resolve));

// Fake receipt row with a conditional pending -> decided claim,
// like claimTransaction's UPDATE ... WHERE status='pending'.
function fakeReceipt(amount) {
  const row = { status: 'pending', amount };
  let balance = 0;
  let credits = 0;
  return {
    row,
    get balance() { return balance; },
    get credits() { return credits; },
    claim: async (status) => {
      await tick();
      if (row.status !== 'pending') return false;
      row.status = status;
      return true;
    },
    credit: async () => {
      await tick();
      credits += 1;
      balance += amount;
      return balance;
    },
    revert: async () => { row.status = 'pending'; },
  };
}

test('runChanges reads changed-row counts from every result shape', () => {
  assert.equal(runChanges([{ id: 1 }]), 1);
  assert.equal(runChanges([]), 0);
  assert.equal(runChanges({ changes: 1 }), 1);
  assert.equal(runChanges({ rowsAffected: 0 }), 0);
  assert.equal(runChanges({ meta: { changes: 1 } }), 1);
  assert.equal(runChanges({}), null);
  assert.equal(runChanges(undefined), null);
});

test('parallel settle of one receipt credits exactly once', async () => {
  const fake = fakeReceipt(50000);
  const settle = () => settleReceiptOnce({
    approve: true,
    claim: fake.claim,
    credit: fake.credit,
    onCreditError: fake.revert,
  });
  const results = await Promise.all([settle(), settle(), settle()]);
  assert.deepEqual(results.map((r) => r.status).sort(), ['already', 'already', 'approved']);
  assert.equal(fake.credits, 1);
  assert.equal(fake.balance, 50000);
});

test('approve-vs-reject race settles exactly once', async () => {
  const fake = fakeReceipt(50000);
  const [approved, rejected] = await Promise.all([
    settleReceiptOnce({ approve: true, claim: fake.claim, credit: fake.credit, onCreditError: fake.revert }),
    settleReceiptOnce({ approve: false, claim: fake.claim, credit: fake.credit, onCreditError: fake.revert }),
  ]);
  const statuses = [approved.status, rejected.status].sort();
  assert.equal(statuses[0], 'already');
  assert.ok(statuses[1] === 'approved' || statuses[1] === 'rejected');
  assert.equal(fake.credits, statuses[1] === 'approved' ? 1 : 0);
});

test('failed credit reverts the claim so the receipt can be retried', async () => {
  const fake = fakeReceipt(50000);
  let failCredit = true;
  const settle = () => settleReceiptOnce({
    approve: true,
    claim: fake.claim,
    credit: async () => {
      if (failCredit) throw new Error('db down');
      return fake.credit();
    },
    onCreditError: fake.revert,
  });
  await assert.rejects(settle(), /db down/);
  assert.equal(fake.row.status, 'pending');
  failCredit = false;
  const retry = await settle();
  assert.equal(retry.status, 'approved');
  assert.equal(fake.balance, 50000);
  assert.equal(fake.credits, 1);
});

// Fake wallet with an atomic conditional debit (balance >= price).
function fakeWallet(start) {
  let balance = start;
  return {
    get balance() { return balance; },
    debit: async (price) => {
      await tick();
      if (balance < price) {
        return { error: 'insufficient', balance, missing: price - balance };
      }
      balance -= price;
      return { ok: true, balance };
    },
    credit: async (price) => {
      await tick();
      balance += price;
      return balance;
    },
  };
}

test('parallel purchases with balance for one file charge once', async () => {
  const wallet = fakeWallet(50000);
  let deliveries = 0;
  const buy = () => chargeDeliverOrRefund({
    debit: () => wallet.debit(50000),
    deliver: async () => { deliveries += 1; return { ok: true }; },
    refund: () => wallet.credit(50000),
  });
  const results = await Promise.all([buy(), buy()]);
  assert.equal(results.filter((r) => r.ok).length, 1);
  assert.equal(results.filter((r) => r.error === 'insufficient').length, 1);
  assert.equal(deliveries, 1);
  assert.equal(wallet.balance, 0);
});

test('delivery failure refunds automatically and retry charges once net', async () => {
  const wallet = fakeWallet(50000);
  let refunds = 0;
  const attempt = (deliver) => chargeDeliverOrRefund({
    debit: () => wallet.debit(50000),
    deliver,
    refund: async () => { refunds += 1; return wallet.credit(50000); },
  });
  const failed = await attempt(async () => ({ error: 'send failed' }));
  assert.equal(failed.error, 'delivery_failed');
  assert.equal(failed.refunded, true);
  assert.equal(wallet.balance, 50000);
  const retried = await attempt(async () => ({ ok: true }));
  assert.equal(retried.ok, true);
  assert.equal(wallet.balance, 0);
  assert.equal(refunds, 1);
});

test('delivery throwing also refunds; insufficient never delivers or refunds', async () => {
  const wallet = fakeWallet(10000);
  let refunds = 0;
  const refund = async () => { refunds += 1; return wallet.credit(50000); };
  const poor = await chargeDeliverOrRefund({
    debit: () => wallet.debit(50000),
    deliver: async () => { throw new Error('must not run'); },
    refund,
  });
  assert.equal(poor.error, 'insufficient');
  assert.equal(refunds, 0);
  await wallet.credit(40000);
  const boom = await chargeDeliverOrRefund({
    debit: () => wallet.debit(50000),
    deliver: async () => { throw new Error('telegram down'); },
    refund,
  });
  assert.equal(boom.error, 'delivery_failed');
  assert.equal(wallet.balance, 50000);
  assert.equal(refunds, 1);
});

test('purchase claim decisions block double charge and allow safe retry', () => {
  const now = 1000000;
  assert.equal(purchaseClaimDecision(null, now), 'claim');
  assert.equal(purchaseClaimDecision({ state: 'charging', at: now }, now), 'in_progress');
  assert.equal(purchaseClaimDecision({ state: 'charged', at: now }, now), 'in_progress');
  assert.equal(purchaseClaimDecision({ state: 'charged', at: now - 120000 }, now), 'retry_delivery');
  assert.equal(purchaseClaimDecision({ state: 'delivered', at: now }, now), 'already_paid');
  assert.equal(purchaseClaimDecision({ state: 'delivered', at: now - 3600000 }, now), 'claim');
  assert.equal(purchaseClaimDecision({ state: 'refunded', at: now }, now), 'claim');
  assert.equal(purchaseClaimDecision({ state: 'failed', at: now }, now), 'claim');
  assert.equal(purchaseClaimDecision({ state: 'credited', at: now }, now), 'finish_refund');
});

test('cooldowns, pending receipt cap and GitHub cache TTL', () => {
  assert.equal(cooldownRemainingMs(null, 1000, 60000), 0);
  assert.equal(cooldownRemainingMs(1000, 31000, 60000), 30000);
  assert.equal(cooldownRemainingMs(1000, 61000, 60000), 0);
  const rows = [
    { user_id: 7, status: 'pending' },
    { user_id: 7, status: 'pending' },
    { user_id: 7, status: 'approved' },
    { user_id: 8, status: 'pending' },
  ];
  assert.equal(countPendingReceipts(rows, 7), 2);
  assert.ok(MAX_PENDING_RECEIPTS >= 1);
  const now = 10000000;
  assert.equal(githubCacheUsable(now - 1000, now, false), true);
  assert.equal(githubCacheUsable(now - 11 * 60000, now, false), false);
  assert.equal(githubCacheUsable(now - 30000, now, true), true);
  assert.equal(githubCacheUsable(now - 120000, now, true), false);
  assert.equal(githubCacheUsable(null, now, false), false);
});

test('backup minimization drops phone, pending settings and private ids', () => {
  const out = minimizeBackup({
    settings: [
      { key: 'file_counter', value: '9' },
      { key: 'pending_support:7', value: '1' },
      { key: 'screen:7', value: '7:1' },
      { key: 'rate:support:7', value: '123' },
      { key: 'purchase_claim:7:F001:1', value: '{}' },
    ],
    users: [{ user_id: 7, username: 'u', phone: 'PHONE-PLACEHOLDER', balance: 5, secret_extra: 'x' }],
    wallet_transactions: [{
      id: 1, user_id: 7, kind: 'charge', amount: 5, status: 'pending',
      receipt_file_id: 'FILE-PLACEHOLDER', receipt_chat_id: -1, receipt_message_id: 3,
    }],
    files: [{ id: 'F001', title: 't', db_chat_id: -1, db_message_id: 2 }],
    github_cache: [{ id: 1, body: '[]' }],
    expiring_messages: [{ id: 1, chat_id: 7, message_id: 2 }],
  });
  assert.deepEqual(out.settings, [{ key: 'file_counter', value: '9' }]);
  assert.ok(!('phone' in out.users[0]));
  assert.ok(!('secret_extra' in out.users[0]));
  assert.equal(out.users[0].balance, 5);
  assert.ok(!('receipt_file_id' in out.wallet_transactions[0]));
  assert.ok(!('receipt_chat_id' in out.wallet_transactions[0]));
  assert.equal(out.wallet_transactions[0].receipt_message_id, 3);
  assert.ok(!('db_chat_id' in out.files[0]));
  assert.ok(!('github_cache' in out));
  assert.ok(!('expiring_messages' in out));
});

test('committed config keeps placeholders and the same export set', () => {
  assert.equal(config.OWNER_TELEGRAM_ID, 0);
  assert.equal(config.CHANNEL_ID, 0);
  assert.equal(config.GROUP_ID, 0);
  assert.equal(config.DB_GROUP_ID, 0);
  assert.equal(config.RECEIPTS_GROUP_ID, 0);
  assert.equal(config.CHANNEL_URL, '');
  assert.equal(config.GROUP_URL, '');
  assert.equal(config.CARD_NUMBER, '');
  assert.deepEqual(Object.keys(config).sort(), [
    'CARD_NUMBER', 'CHANNEL_ID', 'CHANNEL_URL', 'DB_GROUP_ID',
    'GITHUB_USER', 'GROUP_ID', 'GROUP_URL', 'OWNER_TELEGRAM_ID',
    'RECEIPTS_GROUP_ID', 'SOCIALS',
  ]);
});

test('dashboard escapes single quotes and ships a CSP', () => {
  const appJs = readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8');
  assert.match(appJs, /replace\(\/'\/g, '&#39;'\)/);
  const indexHtml = readFileSync(new URL('../dashboard/index.html', import.meta.url), 'utf8');
  assert.match(indexHtml, /Content-Security-Policy/);
  assert.match(indexHtml, /default-src 'self'/);
});
