const { drizzle } = require('drizzle-orm/node-postgres');
const { Pool } = require('pg');
const schema = require('./schema');

const connectionString = process.env.DATABASE_URL || 'postgresql://postgres:password@localhost:5432/musicrooms-db';

// Pool configuration suitable for both local development and Cloud Run horizontal scaling
const pool = new Pool({
  connectionString,
  max: parseInt(process.env.DB_POOL_MAX || '10', 10),
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

pool.on('error', (err) => {
  console.error('Unexpected error on idle PostgreSQL client', err);
});

const db = drizzle(pool, { schema });

module.exports = {
  db,
  pool,
  schema,
};