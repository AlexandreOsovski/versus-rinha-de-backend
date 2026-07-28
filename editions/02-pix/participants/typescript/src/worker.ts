import { pool } from './database';

let running = false;
let interval: NodeJS.Timeout | null = null;

async function processPendingTransfers() {
  if (running) return;
  running = true;

  let client;
  try {
    client = await pool.connect();
  } catch (err) {
    running = false;
    return;
  }

  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '200ms'");

    const { rows: pending } = await client.query(
      `SELECT id, payer_id, payee_id, amount
       FROM transfers
       WHERE status = 'pending'
       ORDER BY created_at ASC
       LIMIT 100
       FOR UPDATE SKIP LOCKED`
    );

    if (pending.length === 0) {
      await client.query('COMMIT');
      return;
    }

    const accountIds = new Set<string>();
    for (const t of pending) {
      accountIds.add(t.payer_id);
      accountIds.add(t.payee_id);
    }

    const sortedIds = Array.from(accountIds).sort();

    const { rows: accounts } = await client.query(
      `SELECT id, balance FROM accounts
       WHERE id = ANY($1::varchar[])
       ORDER BY id
       FOR UPDATE`,
      [sortedIds]
    );

    const accountMap = new Map(accounts.map(a => [a.id, Number(a.balance)]));

    const accountUpdates = new Map<string, number>();
    const completedIds: string[] = [];
    const failedIds: Array<{ id: string; reason: string }> = [];

    for (const transfer of pending) {
      const payerBalance = accountMap.get(transfer.payer_id);
      const payeeBalance = accountMap.get(transfer.payee_id);

      if (payerBalance === undefined || payeeBalance === undefined) {
        failedIds.push({ id: transfer.id, reason: 'account_not_found' });
        continue;
      }

      const amount = Number(transfer.amount);

      const currentPayerBalance = accountUpdates.get(transfer.payer_id) ?? payerBalance;
      const currentPayeeBalance = accountUpdates.get(transfer.payee_id) ?? payeeBalance;

      if (currentPayerBalance >= amount) {
        accountUpdates.set(transfer.payer_id, currentPayerBalance - amount);
        accountUpdates.set(transfer.payee_id, currentPayeeBalance + amount);
        completedIds.push(transfer.id);
      } else {
        failedIds.push({ id: transfer.id, reason: 'insufficient_funds' });
      }
    }

    if (accountUpdates.size > 0) {
      const updateQueries = Array.from(accountUpdates.entries()).map(
        ([id, balance]) => client!.query(
          'UPDATE accounts SET balance = $1, updated_at = NOW() WHERE id = $2',
          [balance, id]
        )
      );
      await Promise.all(updateQueries);
    }

    if (completedIds.length > 0) {
      await client.query(
        `UPDATE transfers SET status = 'completed', failure_reason = NULL
         WHERE id = ANY($1::uuid[])`,
        [completedIds]
      );
    }

    for (const { id, reason } of failedIds) {
      await client.query(
        `UPDATE transfers SET status = 'failed', failure_reason = $1 WHERE id = $2`,
        [reason, id]
      ).catch(() => {});
    }

    await client.query('COMMIT');
  } catch (err: any) {
    try { await client.query('ROLLBACK'); } catch (e) {}
  } finally {
    if (client) client.release();
    running = false;
  }
}

export function startWorker() {
  interval = setInterval(processPendingTransfers, 10);
  console.log('Worker started');
}

export function stopWorker() {
  if (interval) {
    clearInterval(interval);
    interval = null;
  }
}
