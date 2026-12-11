const http = require('node:http');
const { Pool } = require('pg');

const PORT = 3002;
const MAX_NOTIFICATIONS = 50;
const MAX_BODY_BYTES = 10 * 1024;

// With DATABASE_URL set, notifications are stored in PostgreSQL (notification_db) and survive
// restarts. Without it they are kept in memory only, as before.
const { DATABASE_URL } = process.env;
// RDS needs TLS. DB_SSL=true turns it on (encrypted, certificate not verified).
const ssl = process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : undefined;
const pool = DATABASE_URL ? new Pool({ connectionString: DATABASE_URL, ssl }) : null;
if (pool) pool.on('error', (err) => console.error('PostgreSQL connection error:', err.message));
const notifications = [];

function initDb() {
  if (!pool) return Promise.resolve();
  return pool.query(`
    CREATE TABLE IF NOT EXISTS notifications (
      id            SERIAL PRIMARY KEY,
      order_id      INTEGER NOT NULL,
      customer_name TEXT NOT NULL,
      old_status    TEXT NOT NULL,
      new_status    TEXT NOT NULL,
      message       TEXT NOT NULL,
      received_at   TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
}

async function saveNotification(n) {
  if (!pool) {
    notifications.push(n);
    if (notifications.length > MAX_NOTIFICATIONS) notifications.shift();
    return;
  }
  await pool.query(
    `INSERT INTO notifications (order_id, customer_name, old_status, new_status, message)
     VALUES ($1, $2, $3, $4, $5)`,
    [n.orderId, n.customerName, n.oldStatus, n.newStatus, n.message],
  );
}

async function listNotifications() {
  if (!pool) return notifications;
  // Newest MAX_NOTIFICATIONS rows, returned oldest first like the in-memory list
  const { rows } = await pool.query(
    `SELECT order_id AS "orderId", customer_name AS "customerName", old_status AS "oldStatus",
            new_status AS "newStatus", message, received_at AS "receivedAt"
     FROM (SELECT * FROM notifications ORDER BY id DESC LIMIT $1) recent ORDER BY id`,
    [MAX_NOTIFICATIONS],
  );
  return rows;
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= MAX_BODY_BYTES) chunks.push(chunk);
  }
  if (size > MAX_BODY_BYTES) return null;
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return null;
  }
}

function isValid(body) {
  return (
    Number.isInteger(body?.orderId) &&
    ['customerName', 'oldStatus', 'newStatus'].every((key) => typeof body[key] === 'string' && body[key] !== '')
  );
}

async function handle(req, res) {
  const path = req.url.split('?')[0];

  if (req.method === 'POST' && path === '/notify') {
    const body = await readJson(req);
    if (!isValid(body)) {
      return sendJson(res, 400, { error: 'Expected {orderId, customerName, oldStatus, newStatus}' });
    }
    const { orderId, customerName, oldStatus, newStatus } = body;
    const message = `Order #${orderId} (${customerName}): ${oldStatus} -> ${newStatus}`.replace(/[\r\n]+/g, ' ');
    console.log(message);

    const notification = { orderId, customerName, oldStatus, newStatus, message, receivedAt: new Date().toISOString() };
    await saveNotification(notification);
    return sendJson(res, 201, notification);
  }

  // Oldest first, newest last
  if (req.method === 'GET' && path === '/notifications') {
    return sendJson(res, 200, await listNotifications());
  }

  if (req.method === 'GET' && path === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    return res.end('ok');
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
  .then(() => server.listen(PORT, () => console.log(`notification-service listening on ${PORT}`)))
  .catch((err) => {
    console.error('Database setup failed:', err.message);
    process.exit(1); // the container restarts and tries again
  });

process.on('SIGTERM', () => process.exit(0));
