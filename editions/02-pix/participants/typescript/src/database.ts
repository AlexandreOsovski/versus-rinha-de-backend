import { Pool } from 'pg';

const pool = new Pool({
  connectionString: 'postgres://rinha:rinha@db:5432/rinha',
  max: 80,
  min: 20,
  idleTimeoutMillis: 60000,
  connectionTimeoutMillis: 3000,
  allowExitOnIdle: false,
});

export { pool };

export async function connectDB() {
  let retries = 10;
  while (retries > 0) {
    try {
      await pool.query('SELECT 1');
      console.log('Database connected');
      return true;
    } catch (err) {
      retries--;
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
  }
  throw new Error('Failed to connect to database');
}
