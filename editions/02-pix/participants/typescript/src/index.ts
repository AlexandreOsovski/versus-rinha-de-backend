import Fastify from 'fastify';
import { connectDB, pool } from './database';
import { accountsRoutes } from './routes/accounts';
import { transfersRoutes } from './routes/transfers';
import { startWorker, stopWorker } from './worker';

const app = Fastify({
  logger: false,
  trustProxy: true,
  connectionTimeout: 5000,
  keepAliveTimeout: 5000,
  bodyLimit: 1024,
});

app.get('/health', async () => ({ status: 'ok' }));
app.register(accountsRoutes);
app.register(transfersRoutes);

async function start() {
  await connectDB();
  startWorker();

  const port = Number(process.env.PORT) || 3000;
  await app.listen({ port, host: '0.0.0.0' });
  console.log(`Server running on port ${port}`);
}

async function shutdown() {
  stopWorker();
  await app.close();
  await pool.end();
  process.exit(0);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

start();
