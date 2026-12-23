import { LIMITS, RESOURCES, type Cost, type ResourceId } from '@rayon/shared';
import type { Db } from './db';
import { GameError } from './errors';

/**
 * Единственная точка изменения ресурсов игрока.
 * - идемпотентность: (user_id, operation_id) уникален; повтор → applied=false, ничего не меняется
 * - кошелёк блокируется FOR UPDATE, баланс не может уйти в минус (ещё и CHECK в БД)
 * - каждое изменение пишется в ledger
 * Вызывать только внутри транзакции.
 */
export async function applyOperation(
  c: Db,
  userId: number,
  operationId: string,
  reason: string,
  delta: Cost,
): Promise<{ applied: boolean }> {
  const ins = await c.query(
    `INSERT INTO operations(user_id, operation_id, reason) VALUES ($1,$2,$3)
     ON CONFLICT DO NOTHING`,
    [userId, operationId, reason],
  );
  if (ins.rowCount === 0) return { applied: false };

  const w = await c.query(
    `SELECT rubles, materials, authority FROM wallets WHERE user_id=$1 FOR UPDATE`,
    [userId],
  );
  if (!w.rows[0]) throw new GameError(404, 'no_wallet', 'Кошелёк не найден');
  const cur = w.rows[0] as Record<ResourceId, number>;
  const next = { ...cur };

  // в ledger пишется ФАКТИЧЕСКОЕ изменение (с учётом лимита хранилища), чтобы баланс всегда сходился
  const actual: Cost = {};
  for (const r of RESOURCES) {
    const d = Math.trunc(delta[r] ?? 0);
    if (!d) continue;
    const v = cur[r] + d;
    if (v < 0) {
      throw new GameError(400, 'not_enough_resources', `Не хватает ресурса: ${r}`);
    }
    next[r] = Math.min(v, LIMITS.RESOURCE_CAP);
    actual[r] = next[r] - cur[r];
  }

  // авторитет банды = всё, что когда-либо заработано (не уменьшается при тратах)
  const earned = Math.max(0, actual.authority ?? 0);
  await c.query(
    `UPDATE wallets SET rubles=$2, materials=$3, authority=$4, authority_earned=authority_earned+$5 WHERE user_id=$1`,
    [userId, next.rubles, next.materials, next.authority, earned],
  );

  for (const r of RESOURCES) {
    const d = actual[r] ?? 0;
    if (!d) continue;
    await c.query(
      `INSERT INTO ledger(user_id, operation_id, resource, delta, balance_after, reason)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [userId, operationId, r, d, next[r], reason],
    );
  }
  return { applied: true };
}

export function negate(cost: Cost): Cost {
  const out: Cost = {};
  for (const r of RESOURCES) if (cost[r]) out[r] = -(cost[r] as number);
  return out;
}

/** Операция с таким id уже выполнена? (для идемпотентного повтора запроса) */
export async function operationDone(c: Db, userId: number, operationId: string): Promise<boolean> {
  const r = await c.query(`SELECT 1 FROM operations WHERE user_id=$1 AND operation_id=$2`, [
    userId,
    operationId,
  ]);
  return (r.rowCount ?? 0) > 0;
}

export interface ReconcileIssue {
  userId: number;
  resource: string;
  wallet: number;
  ledgerSum: number;
  lastBalanceAfter: number | null;
}

/** Сверка: баланс кошелька == сумма ledger == balance_after последней записи. Пустой список = всё сходится. */
export async function reconcile(
  c: { query: Db['query'] },
  userId?: number,
): Promise<ReconcileIssue[]> {
  const issues: ReconcileIssue[] = [];
  for (const r of RESOURCES) {
    const res = await c.query(
      `SELECT w.user_id, w.${r} AS wallet,
              COALESCE((SELECT SUM(delta) FROM ledger l WHERE l.user_id=w.user_id AND l.resource=$1),0)::int AS ledger_sum,
              (SELECT balance_after FROM ledger l WHERE l.user_id=w.user_id AND l.resource=$1 ORDER BY id DESC LIMIT 1) AS last_after
       FROM wallets w WHERE ($2::int IS NULL OR w.user_id=$2::int)`,
      [r, userId ?? null],
    );
    for (const row of res.rows) {
      const lastOk = row.last_after === null ? row.wallet === 0 : row.last_after === row.wallet;
      if (row.wallet !== row.ledger_sum || !lastOk) {
        issues.push({
          userId: row.user_id,
          resource: r,
          wallet: row.wallet,
          ledgerSum: row.ledger_sum,
          lastBalanceAfter: row.last_after,
        });
      }
    }
  }
  return issues;
}
