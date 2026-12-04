// Testes do plano das contas e da renovação pelo Pix do Mercado Pago (04/12/2026).
// O Mercado Pago é simulado: nenhum Pix de verdade é criado.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../src/worker.js';
import { planInfo, addDays, spToday, runPlanChecks } from '../src/plano.js';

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

/* Mercado Pago falso: guarda os pagamentos e deixa o teste aprovar */
function fakeMP() {
  const pays = new Map(); let next = 9000; const calls = [];
  const fetch = async (u, init = {}) => {
    calls.push({ u: String(u), init });
    assert.match(init.headers.Authorization, /^Bearer TOKEN-TESTE$/);
    if (String(u).endsWith('/v1/payments') && init.method === 'POST') {
      const b = JSON.parse(init.body), id = ++next;
      pays.set(String(id), { id, status: 'pending', external_reference: b.external_reference, transaction_amount: b.transaction_amount });
      return new Response(JSON.stringify({ id, status: 'pending', point_of_interaction: { transaction_data: { qr_code: '000201PIX' + id, qr_code_base64: 'QkFTRTY0' } } }), { status: 201 });
    }
    const m = String(u).match(/\/v1\/payments\/(\d+)$/);
    if (m && pays.has(m[1])) return new Response(JSON.stringify(pays.get(m[1])));
    return new Response('{}', { status: 404 });
  };
  return { pays, calls, fetch };
}

function app({ token = 'TOKEN-TESTE' } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(read('../schema.sql'));
  const env = { DB: d1(db), ADMIN_PASSWORD: 'senha-master-teste', MP_ACCESS_TOKEN: token, ASSETS: { fetch: async () => new Response('ok') } };
  const jar = {};
  const call = async (who, path, method = 'GET', body) => {
    const headers = { 'Content-Type': 'application/json', Origin: 'https://crm.test' };
    if (jar[who]) headers.Cookie = jar[who];
    const r = await worker.fetch(new Request('https://crm.test' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env);
    const c = r.headers.get('set-cookie'); if (c) jar[who] = c.split(';')[0];
    return { status: r.status, data: await r.json().catch(() => null) };
  };
  return { db, env, call };
}
async function contaCliente(call) {
  await call('m', '/api/login', 'POST', { password: 'senha-master-teste' });
  const nova = await call('m', '/api/accounts', 'POST', { username: 'cliente', password: 'senha123' });
  await call('c', '/api/login', 'POST', { username: 'cliente', password: 'senha123' });
  return nova.data.id;
}

test('situação do plano: sem data não vence; 7 dias avisa; passou do dia vence; master nunca vence', () => {
  const hoje = '2026-12-04';
  assert.equal(planInfo({ plan_until: '' }, hoje).expired, false);
  assert.equal(planInfo({ plan_until: '2026-12-20' }, hoje).warn, false);
  assert.deepEqual(planInfo({ plan_until: '2026-12-11', plan_price: 3700 }, hoje), { has_plan: true, until: '2026-12-11', price: 3700, days_left: 7, expired: false, warn: true });
  assert.equal(planInfo({ plan_until: '2026-12-04' }, hoje).expired, false); // vence hoje: ainda entra
  assert.equal(planInfo({ plan_until: '2026-12-03' }, hoje).expired, true);
  assert.equal(planInfo({ is_master: 1, plan_until: '2020-01-01' }, hoje).expired, false);
  assert.equal(addDays('2026-12-20', 30), '2027-01-19');
});

test('master define vencimento e valor; dados errados são recusados', async () => {
  const { call } = app();
  const id = await contaCliente(call);
  assert.equal((await call('m', `/api/accounts/${id}`, 'PUT', { plan_until: '2026-02-31' })).status, 400);
  assert.equal((await call('m', `/api/accounts/${id}`, 'PUT', { plan_price: -5 })).status, 400);
  assert.equal((await call('m', `/api/accounts/${id}`, 'PUT', { plan_until: '2030-01-10', plan_price: 3700 })).status, 200);
  const conta = (await call('m', '/api/accounts')).data.accounts.find(a => a.id === id);
  assert.equal(conta.plan.until, '2030-01-10'); assert.equal(conta.plan.price, 3700);
  // cliente não mexe no próprio plano
  assert.equal((await call('c', `/api/accounts/${id}`, 'PUT', { plan_until: '2099-01-01' })).status, 403);
});

test('conta vencida só entra para renovar; Pix aprovado soma 30 dias uma vez só', async (t) => {
  const mp = fakeMP(); t.mock.method(globalThis, 'fetch', mp.fetch);
  const { call, db } = app();
  const id = await contaCliente(call);
  const ontem = addDays(spToday(), -1);
  await call('m', `/api/accounts/${id}`, 'PUT', { plan_until: ontem, plan_price: 3700 });
  // vencida: bloqueia o CRM, mas mostra o plano
  assert.equal((await call('c', '/api/leads')).status, 402);
  const me = await call('c', '/api/me');
  assert.equal(me.status, 200); assert.equal(me.data.plan.expired, true);
  // gera o Pix
  const pix = await call('c', '/api/plan/pix', 'POST');
  assert.equal(pix.status, 200); assert.equal(pix.data.amount, 3700);
  assert.match(pix.data.qr_code, /^000201PIX/);
  const enviado = JSON.parse(mp.calls[0].init.body);
  assert.equal(enviado.transaction_amount, 37); assert.equal(enviado.payment_method_id, 'pix');
  assert.equal(enviado.notification_url, 'https://crm.test/api/mp/webhook');
  // pedir de novo reaproveita o mesmo Pix
  assert.equal((await call('c', '/api/plan/pix', 'POST')).data.id, pix.data.id);
  assert.equal(mp.calls.filter(c => c.init.method === 'POST').length, 1);
  // ainda não pagou
  assert.equal((await call('c', `/api/plan/pix/${pix.data.id}`)).data.status, 'pending');
  // pagou: aviso do Mercado Pago (o corpo pode mentir; o status vem da API)
  const mpId = db.prepare('SELECT mp_id FROM plan_payments WHERE id=?').get(pix.data.id).mp_id;
  mp.pays.get(mpId).status = 'approved';
  const hook = await worker.fetch(new Request('https://crm.test/api/mp/webhook', { method: 'POST', body: JSON.stringify({ type: 'payment', data: { id: mpId } }) }), { DB: d1(db), MP_ACCESS_TOKEN: 'TOKEN-TESTE' });
  assert.equal(hook.status, 200);
  const esperado = addDays(spToday(), 30); // venceu ontem: conta a partir de hoje
  assert.equal(db.prepare('SELECT plan_until FROM accounts WHERE id=?').get(id).plan_until, esperado);
  // a tela confere de novo e o cron também: não soma outra vez
  const st = await call('c', `/api/plan/pix/${pix.data.id}`);
  assert.equal(st.data.status, 'approved'); assert.equal(st.data.plan.until, esperado);
  await runPlanChecks({ DB: d1(db), MP_ACCESS_TOKEN: 'TOKEN-TESTE' });
  assert.equal(db.prepare('SELECT plan_until FROM accounts WHERE id=?').get(id).plan_until, esperado);
  // liberado
  assert.equal((await call('c', '/api/leads')).status, 200);
});

test('pagando antes de vencer, os 30 dias contam a partir do vencimento', async (t) => {
  const mp = fakeMP(); t.mock.method(globalThis, 'fetch', mp.fetch);
  const { call, db } = app();
  const id = await contaCliente(call);
  const venc = addDays(spToday(), 3);
  await call('m', `/api/accounts/${id}`, 'PUT', { plan_until: venc, plan_price: 3700 });
  assert.equal((await call('c', '/api/me')).data.plan.warn, true);
  const pix = await call('c', '/api/plan/pix', 'POST');
  const mpId = db.prepare('SELECT mp_id FROM plan_payments WHERE id=?').get(pix.data.id).mp_id;
  mp.pays.get(mpId).status = 'approved';
  assert.equal((await call('c', `/api/plan/pix/${pix.data.id}`)).data.status, 'approved');
  assert.equal(db.prepare('SELECT plan_until FROM accounts WHERE id=?').get(id).plan_until, addDays(venc, 30));
});

test('pagamento com valor menor ou de outra referência não libera', async (t) => {
  const mp = fakeMP(); t.mock.method(globalThis, 'fetch', mp.fetch);
  const { call, db } = app();
  const id = await contaCliente(call);
  const venc = addDays(spToday(), 2);
  await call('m', `/api/accounts/${id}`, 'PUT', { plan_until: venc, plan_price: 3700 });
  const pix = await call('c', '/api/plan/pix', 'POST');
  const mpId = db.prepare('SELECT mp_id FROM plan_payments WHERE id=?').get(pix.data.id).mp_id;
  Object.assign(mp.pays.get(mpId), { status: 'approved', transaction_amount: 1 });
  assert.notEqual((await call('c', `/api/plan/pix/${pix.data.id}`)).data.status, 'approved');
  Object.assign(mp.pays.get(mpId), { transaction_amount: 37, external_reference: 'outra-coisa' });
  await call('c', `/api/plan/pix/${pix.data.id}`);
  assert.equal(db.prepare('SELECT plan_until FROM accounts WHERE id=?').get(id).plan_until, venc);
});

test('sem o token do Mercado Pago, o Pix não é gerado e nada quebra', async () => {
  const { call } = app({ token: '' });
  const id = await contaCliente(call);
  await call('m', `/api/accounts/${id}`, 'PUT', { plan_until: addDays(spToday(), 1), plan_price: 3700 });
  const plan = await call('c', '/api/plan');
  assert.equal(plan.data.can_pay, false);
  assert.equal((await call('c', '/api/plan/pix', 'POST')).status, 503);
  assert.equal((await call('c', '/api/leads')).status, 200);
});
