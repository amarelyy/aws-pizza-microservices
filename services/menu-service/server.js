const http = require('node:http');
const { Pool } = require('pg');

const PORT = 3001;
const { DATABASE_URL } = process.env;
if (!DATABASE_URL) {
  console.error('DATABASE_URL is not set');
  process.exit(1);
}

// RDS needs TLS. DB_SSL=true turns it on (encrypted, certificate not verified).
const ssl = process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : undefined;
const pool = new Pool({ connectionString: DATABASE_URL, ssl });
pool.on('error', (err) => console.error('PostgreSQL connection error:', err.message));

// Starting menu, inserted only when the table is empty
const SEED = [
  ['Margherita', 60000],
  ['Pepperoni', 75000],
  ['Hawaiian', 70000],
  ['Veggie', 65000],
];

async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS menu_items (
      id        SERIAL PRIMARY KEY,
      name      TEXT NOT NULL UNIQUE,
      price     INTEGER NOT NULL CHECK (price > 0),
      available BOOLEAN NOT NULL DEFAULT true
    )
  `);
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM menu_items');
  if (rows[0].n === 0) {
    for (const [name, price] of SEED) {
      await pool.query('INSERT INTO menu_items (name, price) VALUES ($1, $2) ON CONFLICT DO NOTHING', [name, price]);
    }
  }
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const path = url.pathname;

  if (req.method === 'GET' && path === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    return res.end('ok');
  }

  if (req.method === 'GET' && path === '/ready') {
    await pool.query('SELECT 1');
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    return res.end('ready');
  }

  if (req.method === 'GET' && path === '/menu') {
    // ?name=Pepperoni looks up one pizza by name (case-insensitive)
    const name = url.searchParams.get('name');
    if (name !== null) {
      const { rows } = await pool.query('SELECT * FROM menu_items WHERE lower(name) = lower($1)', [name]);
      if (rows.length === 0) return sendJson(res, 404, { error: 'Pizza not on the menu' });
      return sendJson(res, 200, rows[0]);
    }
    const { rows } = await pool.query('SELECT * FROM menu_items ORDER BY id');
    return sendJson(res, 200, rows);
  }

  const match = path.match(/^\/menu\/(\d+)$/);
  if (req.method === 'GET' && match) {
    const id = Number(match[1]);
    if (id > 2147483647) return sendJson(res, 404, { error: 'Pizza not on the menu' });
    const { rows } = await pool.query('SELECT * FROM menu_items WHERE id = $1', [id]);
    if (rows.length === 0) return sendJson(res, 404, { error: 'Pizza not on the menu' });
    return sendJson(res, 200, rows[0]);
  }

  sendJson(res, 404, { error: 'Not found' });
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    console.error(err);
    if (!res.headersSent) sendJson(res, 500, { error: 'Internal server error' });
  });
});

initDb()
  .then(() => server.listen(PORT, () => console.log(`menu-service listening on ${PORT}`)))
  .catch((err) => {
    console.error('Database setup failed:', err.message);
    process.exit(1); // the container restarts and tries again
  });

process.on('SIGTERM', () => process.exit(0));
