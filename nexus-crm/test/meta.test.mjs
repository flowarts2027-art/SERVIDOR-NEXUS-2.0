// API oficial da Meta (04/12/2026), com a Meta simulada. Rodar: node --test nexus-crm/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../src/worker.js';

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8');
function d1(sqlite) {
  const stmt = (sql, args = []) => { const st = sqlite.prepare(sql); return {
    bind: (...a) => stmt(sql, a), first: async () => st.get(...args) ?? null, all: async () => ({ results: st.all(...args) }),
    run: async () => { const r = st.run(...args); return { meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } }; } }; };
  return { prepare: stmt, batch: async l => { for (const s of l) await s.run(); } };
}
const sent = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, o = {}) => {
  const url = String(u);
  if (!url.startsWith('https://graph.facebook.com/')) return realFetch(u, o);
  assert.equal(o.headers.Authorization, 'Bearer TOKEN-TESTE');
  const ok = b => new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (url.includes('/111?fields=')) return ok({ display_phone_number: '+55 21 96481-6185', verified_name: 'Flow Arts' });
  if (url.endsWith('/222/subscribed_apps')) return ok({ success: true });
  if (url.includes('/222/message_templates')) return ok({ data: [{ name: 'retorno', language: 'pt_BR', status: 'APPROVED', components: [{ type: 'BODY', text: 'Olá {{1}}, tudo bem?' }] }, { name: 'x', status: 'REJECTED', components: [] }] });
  if (url.endsWith('/111/messages')) {
    const b = JSON.parse(o.body); sent.push(b);
    if (b.to === '5521900000000' && b.type !== 'template') return new Response(JSON.stringify({ error: { code: 131047, message: 're-engagement' } }), { status: 400 });
    return ok({ messages: [{ id: 'wamid.' + sent.length }] });
  }
  return new Response('{}', { status: 404 });
};

test('API oficial: conecta, envia, recebe pelo webhook, tracinhos, 24 horas e modelos', async () => {
  const db = new DatabaseSync(':memory:'); db.exec(read('../schema.sql'));
  const env = { DB: d1(db), ADMIN_PASSWORD: 'senha-master-teste', ASSETS: { fetch: async () => new Response('ok') } };
  let cookie = '';
  const call = async (path, method = 'GET', body) => {
    const r = await worker.fetch(new Request('https://crm.test' + path, { method, headers: { 'Content-Type': 'application/json', Origin: 'https://crm.test', ...(cookie ? { Cookie: cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }), env);
    const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0];
    const t = await r.text(); let data; try { data = JSON.parse(t); } catch { data = t; }
    return { status: r.status, data };
  };
  await call('/api/login', 'POST', { password: 'senha-master-teste' });
  // ainda não dá para trocar sem testar
  assert.equal((await call('/api/whatsapp/mode', 'POST', { mode: 'cloud' })).status, 400);
  const cfg = await call('/api/whatsapp/cloud', 'PUT', { phone_id: '111', waba_id: '222', token: 'TOKEN-TESTE' });
  assert.equal(cfg.status, 200); assert.equal(cfg.data.ok, true); assert.equal(cfg.data.name, 'Flow Arts'); assert.equal(cfg.data.has_token, true);
  assert.ok(!JSON.stringify(cfg.data).includes('TOKEN-TESTE'));
  assert.notEqual(db.prepare('SELECT cloud_token FROM accounts WHERE id=1').get().cloud_token, 'TOKEN-TESTE'); // guardado criptografado
  assert.equal((await call('/api/whatsapp/mode', 'POST', { mode: 'cloud' })).status, 200);
  assert.equal((await call('/api/whatsapp')).data.state, 'online');
  // a ponte do QR Code não liga esta conta
  const lead = (await call('/api/leads', 'POST', { name: 'Ana', phone: '21999990001' })).data.id;
  assert.equal((await call(`/api/leads/${lead}/messages`, 'POST', { text: 'Olá Ana' })).status, 200);
  assert.deepEqual(sent.at(-1), { messaging_product: 'whatsapp', recipient_type: 'individual', to: '5521999990001', type: 'text', text: { body: 'Olá Ana', preview_url: true } });
  let msgs = (await call(`/api/leads/${lead}/messages`)).data.messages;
  assert.equal(msgs.at(-1).status, 'sent');
  // webhook: verificação e mensagem que chega + tracinho azul
  const hook = cfg.data.webhook_url.replace('https://crm.test', '');
  assert.equal((await call(`${hook}?hub.mode=subscribe&hub.verify_token=${cfg.data.verify_token}&hub.challenge=123`)).data, 123);
  assert.equal((await call(`${hook}?hub.mode=subscribe&hub.verify_token=errado&hub.challenge=123`)).status, 403);
  const w = { entry: [{ changes: [{ value: { metadata: { phone_number_id: '111' }, contacts: [{ wa_id: '5521988887777', profile: { name: 'Carla' } }],
    messages: [{ from: '5521988887777', id: 'wamid.IN1', timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: 'Quero saber o preço' } }],
    statuses: [{ id: 'wamid.1', status: 'read' }] } }] }] };
  assert.equal((await call(hook, 'POST', w)).status, 200);
  const carla = (await call('/api/leads')).data.leads.find(l => l.phone === '5521988887777');
  assert.equal(carla.name, 'Carla'); assert.equal(carla.unread, 1);
  msgs = (await call(`/api/leads/${lead}/messages`)).data.messages;
  assert.equal(msgs.at(-1).status, 'read');
  // passaram 24 horas: falha com explicação
  const old = (await call('/api/leads', 'POST', { name: 'Velho', phone: '21900000000' })).data.id;
  await call(`/api/leads/${old}/messages`, 'POST', { text: 'oi' });
  const m2 = (await call(`/api/leads/${old}/messages`)).data.messages.at(-1);
  assert.equal(m2.status, 'failed'); assert.match(m2.error, /24 horas/);
  // modelos aprovados
  const tpl = (await call('/api/whatsapp/cloud/templates')).data.templates;
  assert.deepEqual(tpl, [{ name: 'retorno', language: 'pt_BR', body: 'Olá {{1}}, tudo bem?', params: 1 }]);
  { const r = await call(`/api/leads/${old}/template`, "POST", { name: "retorno", language: "pt_BR", params: ["João"], preview: "Olá João, tudo bem?" }); assert.equal(r.status, 201, JSON.stringify(r.data)); }
  assert.equal(sent.at(-1).type, 'template'); assert.equal(sent.at(-1).template.components[0].parameters[0].text, 'João');
  // volta para QR Code
  assert.equal((await call('/api/whatsapp/mode', 'POST', { mode: 'qr' })).status, 200);
  assert.equal((await call('/api/whatsapp')).data.mode, undefined);
});
