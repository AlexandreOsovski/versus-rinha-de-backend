import { FastifyInstance } from 'fastify';
import { pool } from '../database';

export async function accountsRoutes(app: FastifyInstance) {
  app.post('/accounts', async (request, reply) => {
    const { id, balance } = request.body as any;

    if (!id || typeof id !== 'string' || id.length === 0 || id.length > 64) {
      return reply.status(422).send({ error: 'id inválido' });
    }

    if (typeof balance !== 'number' || !Number.isInteger(balance) || balance < 0) {
      return reply.status(422).send({ error: 'balance inválido' });
    }

    try {
      const result = await pool.query(
        'INSERT INTO accounts (id, balance) VALUES ($1, $2) RETURNING id, balance',
        [id, balance]
      );

      return reply.status(201).send({
        id: result.rows[0].id,
        balance: Number(result.rows[0].balance)
      });
    } catch (err: any) {
      if (err.code === '23505') {
        return reply.status(409).send({ error: 'Conta já existe' });
      }
      console.error('Error creating account:', err);
      return reply.status(500).send({ error: 'Internal server error' });
    }
  });

  app.get('/accounts/:id/statement', async (request, reply) => {
    const { id } = request.params as { id: string };

    try {
      const accountResult = await pool.query(
        'SELECT id, balance FROM accounts WHERE id = $1',
        [id]
      );

      if (accountResult.rows.length === 0) {
        return reply.status(404).send({ error: 'Conta não encontrada' });
      }

      const transfersResult = await pool.query(
        `SELECT id, payer_id, payee_id, amount, status,
                created_at, failure_reason
         FROM transfers
         WHERE (payer_id = $1 OR payee_id = $1) AND status = 'completed'
         ORDER BY created_at DESC
         LIMIT 100`,
        [id]
      );

      return reply.send({
        accountId: accountResult.rows[0].id,
        balance: Number(accountResult.rows[0].balance),
        transfers: transfersResult.rows.map((t: any) => ({
          id: t.id,
          payerId: t.payer_id,
          payeeId: t.payee_id,
          amount: Number(t.amount),
          status: t.status,
          createdAt: t.created_at,
          failureReason: t.failure_reason
        }))
      });
    } catch (err) {
      console.error('Statement error:', err);
      return reply.status(500).send({ error: 'Internal server error' });
    }
  });
}
