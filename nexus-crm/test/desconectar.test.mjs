// Teste do botão "Desconectar este WhatsApp" (04/12/2026). Rodar: node --test nexus-crm/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../src/worker.js';

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8');
function d1(sqlite) {
  const stmt = (sql, args = []) => {
    const st = sqlite.prepare(sql);
    return {
      bind: (...a) => stmt(sql, a),
      first: async () => st.get(...args) ?? null,
      all: async () => ({ results: st.all(...args) }),
      run: async () => { const r = st.run(...args); return { meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } }; },
    };
  };
  return { prepare: stmt, batch: async list => { const out = []; for (const s of list) out.push(await s.run()); return out; } };
}

test('desconectar: a ponte recebe o pedido uma vez só e a outra conta não é afetada', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(read('../schema.sql'));
  const env = { DB: d1(db), ADMIN_PASSWORD: 'senha-master-teste', ASSETS: { fetch: async () => new Response('ok') } };
  let cookie = '';
  const call = async (path, method = 'GET', body) => {
    const headers = { 'Content-Type': 'application/json', Origin: 'https://crm.test' };
    if (cookie) headers.Cookie = cookie;
    const r = await worker.fetch(new Request('https://crm.test' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env);
    const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0];
    return { status: r.status, data: await r.json().catch(() => null) };
  };
  const bridge = async (key, body) => {
    const r = await worker.fetch(new Request('https://crm.test/api/bridge/status', { method: 'POST', headers: { 'x-bridge-key': key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), env);
    return r.json();
  };
  assert.equal((await call('/api/login', 'POST', { password: 'senha-master-teste' })).status, 200);
  assert.equal((await call('/api/accounts', 'POST', { username: 'amigo', password: '123456', company_name: 'Loja' })).status, 201);
  const kM = db.prepare('SELECT bridge_key FROM accounts WHERE id=1').get().bridge_key;
  const kA = db.prepare("SELECT bridge_key FROM accounts WHERE username='amigo'").get().bridge_key;

  // conectado: mostra o número e nada de desconectar
  assert.deepEqual(await bridge(kM, { state: 'online', phone: '5521964816185' }), { ok: true });
  await bridge(kA, { state: 'online', phone: '5521911112222' });
  let wa = (await call('/api/whatsapp')).data;
  assert.equal(wa.state, 'online'); assert.equal(wa.phone, '5521964816185'); assert.equal(wa.logout_pending, false);

  // aba Contas mostra de quem é cada conta (número do WhatsApp conectado)
  const contas = (await call('/api/accounts')).data.accounts;
  assert.equal(contas.find(a => a.username === 'amigo').wa_phone, '5521911112222');

  // aperta "Desconectar"
  assert.equal((await call('/api/whatsapp/logout', 'POST', {})).status, 200);
  wa = (await call('/api/whatsapp')).data;
  assert.equal(wa.logout_pending, true); assert.equal(wa.state, 'connecting'); assert.equal(wa.phone, '');

  // a ponte da outra conta não recebe o pedido
  assert.deepEqual(await bridge(kA, { state: 'online', phone: '5521911112222' }), { ok: true });
  // a ponte da master recebe uma vez só
  assert.deepEqual(await bridge(kM, { state: 'online', phone: '5521964816185' }), { ok: true, logout: true });
  assert.deepEqual(await bridge(kM, { state: 'qr', qr: 'QR-NOVO' }), { ok: true });
  wa = (await call('/api/whatsapp')).data;
  assert.equal(wa.state, 'qr'); assert.equal(wa.qr, 'QR-NOVO'); assert.equal(wa.logout_pending, false);

  // sem login não desconecta ninguém
  cookie = '';
  assert.equal((await call('/api/whatsapp/logout', 'POST', {})).status, 401);
});
