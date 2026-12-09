// Dashboard: set a user's wallet balance by hand. The signed delta
// is written to the ledger as kind 'adjust', so money history stays
// auditable — the same rule as the bot's manual fix. Owner-only.
import { EndpointError } from 'sdk';
import { requireOwner } from '../lib/admin.js';
import { getUser, setUserBalanceCas, insertTransaction } from '../lib/store.js';

export default async function (input, ctx) {
  requireOwner(ctx);
  const user = await getUser(input?.userId);
  if (!user) throw new EndpointError('user not found');
  // Compare-and-swap on the current balance, so a concurrent
  // credit/debit is never overwritten; the ledger delta comes from
  // the swap that actually landed.
  const res = await setUserBalanceCas(user.user_id, input?.balance);
  if (!res) throw new EndpointError('user not found');
  const delta = res.balance - res.previous;
  if (delta !== 0) {
    try {
      await insertTransaction({
        userId: user.user_id,
        username: user.username,
        kind: 'adjust',
        amount: delta,
        status: 'approved',
      });
    } catch (err) {
      // No ledger row, no balance change: swap back and report.
      await setUserBalanceCas(user.user_id, res.previous);
      throw err;
    }
  }
  return { userId: user.user_id, balance: res.balance };
}
