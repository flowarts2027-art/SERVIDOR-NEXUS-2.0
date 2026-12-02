// Testes do lembrete automático de pagamento (02/12/2026). Rodar: node --test nexus-crm/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../src/worker.js';
import { reminderDue, runReminders, reminderText } from '../src/lembretes.js';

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
const cfg = { before: 2, after: 1 };
// 12h em Brasília = 15h UTC
const at = day => new Date(`${day}T15:00:00Z`);

function banco({ online = true, enabled = 1 } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(read('../schema.sql'));
  db.prepare(`UPDATE accounts SET company_name='Loja', pix_key='x@y.com', receiver_name='JOAO', receiver_city='MAGE',
    rem_enabled=?, wa_state=?, wa_seen_at=? WHERE id=1`).run(enabled, online ? 'online' : 'offline', new Date().toISOString());
  db.exec(`INSERT INTO clients(name,whatsapp,monthly_amount,due_day,created_at) VALUES('Maria Souza','21999990001',5000,10,'2026-11-01 10:00:00')`);
  return db;
}
async function rodar(db, day) {
  const env = { DB: d1(db) };
  // mesma geração de cobrança Pix do worker; a data é controlada pelo teste
  const { __reminderHelpers } = await import('../src/worker.js');
  return runReminders(env, __reminderHelpers, { now: at(day) });
}
const outs = db => db.prepare("SELECT body FROM messages WHERE direction='out' ORDER BY id").all().map(r => r.body);

test('qual lembrete vale em cada dia (vencimento dia 10, 2 dias antes, 1 depois)', () => {
  assert.equal(reminderDue('2026-12-07', 10, cfg), null);
  assert.deepEqual(reminderDue('2026-12-08', 10, cfg), { month: '2026-12', due: '2026-12-10', stage: 'antes' });
  assert.equal(reminderDue('2026-12-09', 10, cfg).stage, 'antes');
  assert.equal(reminderDue('2026-12-10', 10, cfg).stage, 'dia');
  assert.equal(reminderDue('2026-12-11', 10, cfg).stage, 'depois');
  assert.equal(reminderDue('2026-12-18', 10, cfg).stage, 'depois'); // ainda tenta se o WhatsApp estava desligado
  assert.equal(reminderDue('2026-12-19', 10, cfg), null);
});

test('vencimento dia 1 avisa no fim do mês anterior; dia 31 vira o último dia do mês', () => {
  assert.deepEqual(reminderDue('2026-12-30', 1, cfg), { month: '2027-01', due: '2027-01-01', stage: 'antes' });
  assert.deepEqual(reminderDue('2027-02-28', 31, cfg), { month: '2027-02', due: '2027-02-28', stage: 'dia' });
  assert.deepEqual(reminderDue('2027-01-02', 31, cfg), { month: '2026-12', due: '2026-12-31', stage: 'depois' });
});

test('cliente cadastrado depois do vencimento não recebe cobrança vencida', () => {
  assert.equal(reminderDue('2026-12-11', 10, cfg, '2026-12-11'), null);
  assert.equal(reminderDue('2027-01-08', 10, cfg, '2026-12-11').stage, 'antes');
});

test('mensagem troca {nome}, {valor}, {vencimento} e {link}', () => {
  const t = reminderText('Olá {nome}, {valor} vence {vencimento}: {link}', { name: 'Maria Souza' },
    { amount: 5000, due_date: '2026-12-10' }, 'https://crm/pagar/abc', c => 'R$ ' + (c / 100).toFixed(2));
  assert.equal(t, 'Olá Maria, R$ 50.00 vence 10/12/2026: https://crm/pagar/abc');
});

test('manda antes, no dia e depois, uma vez cada, com a cobrança Pix do mês', async () => {
  const db = banco();
  assert.equal((await rodar(db, '2026-12-08')).sent, 1);
  assert.equal((await rodar(db, '2026-12-08')).sent, 0, 'não repete no mesmo dia');
  assert.equal((await rodar(db, '2026-12-09')).sent, 0, 'o "antes" sai uma vez só');
  assert.equal((await rodar(db, '2026-12-10')).sent, 1);
  assert.equal((await rodar(db, '2026-12-11')).sent, 1);
  assert.equal((await rodar(db, '2026-12-12')).sent, 0);
  const m = outs(db);
  assert.equal(m.length, 3);
  assert.match(m[0], /^Olá Maria! .*R\$\s?50,00 vence em 10\/12\/2026.*\/pagar\/[a-f0-9]{32}$/);
  assert.match(m[1], /vence hoje/);
  assert.match(m[2], /ainda não identificamos/);
  const ch = db.prepare('SELECT * FROM charges').all();
  assert.equal(ch.length, 1); assert.equal(ch[0].reference_month, '2026-12'); assert.equal(ch[0].due_date, '2026-12-10');
  assert.ok(ch[0].pix_code.startsWith('000201'));
});

test('quem pagou ou apertou "Já paguei" não recebe lembrete', async () => {
  const db = banco();
  await rodar(db, '2026-12-08');
  db.exec("UPDATE charges SET status='awaiting'");
  assert.equal((await rodar(db, '2026-12-10')).sent, 0);
  db.exec("UPDATE charges SET status='paid'");
  assert.equal((await rodar(db, '2026-12-11')).sent, 0);
});

test('desligado, WhatsApp fora ou fora do horário: não manda nada', async () => {
  assert.equal((await rodar(banco({ enabled: 0 }), '2026-12-10')).sent, 0);
  assert.equal((await rodar(banco({ online: false }), '2026-12-10')).sent, 0);
  const db = banco();
  const env = { DB: d1(db) };
  const { __reminderHelpers } = await import('../src/worker.js');
  assert.equal((await runReminders(env, __reminderHelpers, { now: new Date('2026-12-10T09:00:00Z') })).sent, 0, '6h em Brasília');
  assert.equal(outs(db).length, 0);
});

test('conta sem Pix não quebra as outras contas', async () => {
  const db = banco();
  db.exec("INSERT INTO accounts(username,active,bridge_key,rem_enabled,wa_state,wa_seen_at) VALUES('semPix',1,'k2',1,'online','" + new Date().toISOString() + "')");
  db.exec("INSERT INTO clients(account_id,name,whatsapp,monthly_amount,due_day,created_at) VALUES(2,'Zé','21999990002',3000,10,'2026-11-01')");
  assert.equal((await rodar(db, '2026-12-10')).sent, 1);
});

test('tela: salvar e ler a configuração do lembrete pela API', async () => {
  const db = banco({ enabled: 0 });
  const env = { DB: d1(db), ADMIN_PASSWORD: 'senha-master-teste', ASSETS: { fetch: async () => new Response('ok') } };
  let cookie = '';
  const call = async (path, method = 'GET', body) => {
    const r = await worker.fetch(new Request('https://crm.test' + path, { method, headers: { 'Content-Type': 'application/json', Origin: 'https://crm.test', Cookie: cookie }, body: body && JSON.stringify(body) }), env);
    const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0];
    return { status: r.status, data: await r.json() };
  };
  assert.equal((await call('/api/login', 'POST', { username: 'master', password: 'senha-master-teste' })).status, 200);
  const g = await call('/api/reminders');
  assert.equal(g.data.enabled, 0); assert.equal(g.data.before, 2); assert.match(g.data.msg_day, /vence hoje/);
  const body = { enabled: true, before: 3, after: 2, msg_before: 'a {link}', msg_day: 'b {link}', msg_after: 'c {link}' };
  assert.equal((await call('/api/reminders', 'PUT', body)).status, 200);
  const g2 = await call('/api/reminders');
  assert.equal(g2.data.enabled, 1); assert.equal(g2.data.before, 3); assert.equal(g2.data.msg_after, 'c {link}');
  assert.equal((await call('/api/reminders', 'PUT', { ...body, before: 99 })).status, 400);
});
