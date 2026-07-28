import { FastifyInstance } from 'fastify';
import { pool } from '../database';
import { randomUUID } from 'crypto';

export async function transfersRoutes(app: FastifyInstance) {
  app.post('/transfers', async (request, reply) => {
    const { payerId, payeeId, amount, idempotencyKey } = request.body as any;

    if (!payerId || !payeeId || payerId === payeeId ||
        typeof payerId !== 'string' || typeof payeeId !== 'string' ||
        payerId.length > 64 || payeeId.length > 64) {
      return reply.status(422).send({ error: 'Dados inválidos' });
    }
    if (!amount || !Number.isInteger(amount) || amount <= 0) {
      return reply.status(422).send({ error: 'amount inválido' });
    }
    if (!idempotencyKey || typeof idempotencyKey !== 'string' || idempotencyKey.length > 128) {
      return reply.status(422).send({ error: 'idempotencyKey inválida' });
    }

    try {
      const result = await pool.query(
        `INSERT INTO transfers (id, payer_id, payee_id, amount, status, idempotency_key, failure_reason)
         VALUES ($1, $2, $3, $4, 'pending', $5, NULL)
         ON CONFLICT (idempotency_key) DO NOTHING
         RETURNING id, payer_id, payee_id, amount, status, created_at, idempotency_key, failure_reason`,
        [randomUUID(), payerId, payeeId, amount, idempotencyKey]
      );

      if (result.rows.length > 0) {
        const t = result.rows[0];
        return reply.status(201).send({
          id: t.id,
          payerId: t.payer_id,
          payeeId: t.payee_id,
          amount: Number(t.amount),
          status: t.status,
          createdAt: t.created_at,
          idempotencyKey: t.idempotency_key,
          failureReason: t.failure_reason
        });
      }

      const existing = await pool.query(
        `SELECT id, payer_id, payee_id, amount, status, created_at, idempotency_key, failure_reason
         FROM transfers WHERE idempotency_key = $1`,
        [idempotencyKey]
      );

      const t = existing.rows[0];
      return reply.status(200).send({
        id: t.id,
        payerId: t.payer_id,
        payeeId: t.payee_id,
        amount: Number(t.amount),
        status: t.status,
        createdAt: t.created_at,
        idempotencyKey: t.idempotency_key,
        failureReason: t.failure_reason
      });
    } catch (err: any) {
      console.error('Transfer error:', err.message);
      return reply.status(500).send({ error: 'Internal server error' });
    }
  });

  app.get('/transfers/:id', async (request, reply) => {
    const { id } = request.params as { id: string };

    try {
      const result = await pool.query(
        `SELECT id, payer_id, payee_id, amount, status, created_at, failure_reason, idempotency_key
         FROM transfers WHERE id = $1`,
        [id]
      );

      if (result.rows.length === 0) {
        return reply.status(404).send({ error: 'Transferência não encontrada' });
      }

      const t = result.rows[0];
      return reply.send({
        id: t.id,
        payerId: t.payer_id,
        payeeId: t.payee_id,
        amount: Number(t.amount),
        status: t.status,
        createdAt: t.created_at,
        failureReason: t.failure_reason,
        idempotencyKey: t.idempotency_key
      });
    } catch (err: any) {
      console.error('Find transfer error:', err.message);
      return reply.status(500).send({ error: 'Internal server error' });
    }
  });
}
