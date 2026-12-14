import pg from 'pg';
import 'dotenv/config';

const { Pool } = pg;

// ── Validate required environment ──────────────────────────────────────
if (!process.env.DATABASE_URL) {
  console.error(
    '[db] Fatal: DATABASE_URL is not set.\n' +
    '     Copy server/.env.example to server/.env and add your Supabase connection string.'
  );
  process.exit(1);
}

/** Returns true when DATABASE_URL targets a local PostgreSQL instance. */
function isLocalDatabaseUrl(urlString) {
  try {
    const { hostname } = new URL(urlString);
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
  } catch {
    return /(?:localhost|127\.0\.0\.1)/i.test(urlString);
  }
}

const isLocalDb = isLocalDatabaseUrl(process.env.DATABASE_URL);

// ── Create connection pool ─────────────────────────────────────────────
// Uses the connection string from DATABASE_URL (e.g., Supabase or Render/Railway Postgres).
// Enables SSL (rejectUnauthorized: false) for production and remote DBs,
// while disabling SSL when DATABASE_URL points to localhost.
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
  ssl: !isLocalDb ? { rejectUnauthorized: false } : false,
});

// ── Log pool-level errors (without exposing credentials) ───────────────
pool.on('error', (err) => {
  console.error('[db] Unexpected pool error:', err.message);
});

// ── Graceful shutdown helper ───────────────────────────────────────────
/**
 * Drain all clients and close the pool.
 * Call this when the process is shutting down.
 */
export async function closePool() {
  try {
    await pool.end();
    console.log('[db] Connection pool closed.');
  } catch (err) {
    console.error('[db] Error closing pool:', err.message);
  }
}

export default pool;
