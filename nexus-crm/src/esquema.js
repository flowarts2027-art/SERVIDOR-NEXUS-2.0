/* Colunas e tabelas novas (04/12/2026): fotos/áudios, agenda e ficha do cliente.
   O CRM cria sozinho o que faltar no banco, uma vez por instância (erros de "já existe" são ignorados).
   O mesmo também está no schema.sql para banco novo. */
const COLUMNS = [
  "ALTER TABLE messages ADD COLUMN media_id INTEGER",
  "ALTER TABLE leads ADD COLUMN email TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE leads ADD COLUMN document TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE leads ADD COLUMN address TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE leads ADD COLUMN birthday TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE leads ADD COLUMN source TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE accounts ADD COLUMN wa_logout INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE accounts ADD COLUMN wa_phone TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE messages ADD COLUMN error TEXT",
  "ALTER TABLE leads ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE leads ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE leads ADD COLUMN archived INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE accounts ADD COLUMN wa_mode TEXT NOT NULL DEFAULT 'qr'",
  "ALTER TABLE accounts ADD COLUMN cloud_phone_id TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE accounts ADD COLUMN cloud_waba_id TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE accounts ADD COLUMN cloud_token TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE accounts ADD COLUMN cloud_secret TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE accounts ADD COLUMN cloud_verify TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE accounts ADD COLUMN cloud_hook TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE accounts ADD COLUMN cloud_ok INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE accounts ADD COLUMN cloud_number TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE accounts ADD COLUMN cloud_name TEXT NOT NULL DEFAULT ''",
];
const TABLES = [
  `CREATE TABLE IF NOT EXISTS media (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL,
    mime TEXT NOT NULL DEFAULT 'application/octet-stream',
    name TEXT NOT NULL DEFAULT '',
    size INTEGER NOT NULL DEFAULT 0,
    data BLOB,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  'CREATE INDEX IF NOT EXISTS idx_media_created ON media(created_at)',
  `CREATE TABLE IF NOT EXISTS appointments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL,
    lead_id INTEGER,
    name TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    starts_at TEXT NOT NULL,
    minutes INTEGER NOT NULL DEFAULT 30,
    status TEXT NOT NULL DEFAULT 'marcado',
    reminded INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  'CREATE INDEX IF NOT EXISTS idx_appt_account ON appointments(account_id, starts_at)',
  `CREATE TABLE IF NOT EXISTS statuses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL,
    mine INTEGER NOT NULL DEFAULT 0,
    wa_id TEXT NOT NULL,
    phone TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL DEFAULT 'text',
    bg TEXT NOT NULL DEFAULT '',
    media_id INTEGER,
    state TEXT NOT NULL DEFAULT 'received',
    created_at TEXT NOT NULL,
    UNIQUE(account_id, wa_id)
  )`,
  'CREATE INDEX IF NOT EXISTS idx_status_account ON statuses(account_id, created_at)',
  `CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    price INTEGER NOT NULL DEFAULT 0,
    description TEXT NOT NULL DEFAULT '',
    media_id INTEGER,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS appt_cfg (
    account_id INTEGER PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 0,
    hours INTEGER NOT NULL DEFAULT 24,
    message TEXT NOT NULL DEFAULT ''
  )`,
];

const done = new WeakMap();
export function ensureSchema(env) {
  if (!env?.DB) return Promise.resolve();
  if (!done.has(env.DB)) {
    done.set(env.DB, (async () => {
      for (const sql of TABLES) { try { await env.DB.prepare(sql).run(); } catch (e) { console.error('esquema', e?.message); } }
      for (const sql of COLUMNS) { try { await env.DB.prepare(sql).run(); } catch { /* coluna já existe */ } }
    })());
  }
  return done.get(env.DB);
}
