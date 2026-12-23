const express = require('express');
const mysql   = require('mysql2/promise');
const cors    = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

let db;

async function connect() {
  // Retry until MySQL is ready
  while (true) {
    try {
      db = await mysql.createConnection({
        host:     process.env.DB_HOST     || 'localhost',
        port:     process.env.DB_PORT     || 3306,
        database: process.env.DB_NAME     || 'myappdb',
        user:     process.env.DB_USER     || 'appuser',
        password: process.env.DB_PASSWORD,
      });
      await db.execute(`
        CREATE TABLE IF NOT EXISTS counter (
          id    INT PRIMARY KEY DEFAULT 1,
          value INT NOT NULL DEFAULT 0
        )
      `);
      await db.execute(
        'INSERT INTO counter (id, value) VALUES (1, 0) ON DUPLICATE KEY UPDATE id=id'
      );
      console.log('Connected to MySQL');
      return;
    } catch (err) {
      console.log('MySQL not ready, retrying in 3s...', err.message);
      await new Promise(r => setTimeout(r, 3000));
    }
  }
}

// Express 4 does not forward rejected promises to the error handler on its own.
const asyncHandler = fn => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

app.get('/health', (req, res) => res.json({ status: 'ok' }));

app.get('/api/counter', asyncHandler(async (req, res) => {
  const [rows] = await db.execute('SELECT value FROM counter WHERE id = 1');
  res.json({ count: rows[0].value });
}));

app.post('/api/counter', asyncHandler(async (req, res) => {
  await db.execute('UPDATE counter SET value = value + 1 WHERE id = 1');
  const [rows] = await db.execute('SELECT value FROM counter WHERE id = 1');
  res.json({ count: rows[0].value });
}));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'internal error' });
});

connect().then(() => {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => console.log(`Backend on port ${PORT}`));
});
