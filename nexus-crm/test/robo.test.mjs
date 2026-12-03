// Testes do robô de respostas automáticas (03/12/2026). Rodar: node --test nexus-crm/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../src/worker.js';
import { matchRule, readReplies, sitePayload, fillName, validSiteUrl } from '../src/robo.js';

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
function banco() {
  const db = new DatabaseSync(':memory:');
  db.exec(read('../schema.sql'));
  db.prepare(`UPDATE accounts SET company_name='Loja Teste', wa_state='online', wa_seen_at=? WHERE id=1`).run(new Date().toISOString());
  return db;
}
const key = db => db.prepare('SELECT bridge_key FROM accounts WHERE id=1').get().bridge_key;
const outs = db => db.prepare("SELECT body FROM messages WHERE direction='out' ORDER BY id").all().map(r => r.body);
async function chega(db, env, body, extra = {}) {
  const req = new Request('https://crm.test/api/bridge/inbound', {
    method: 'POST', headers: { 'x-bridge-key': key(db), 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ phone: '5521999990001', name: 'Maria Souza', body, wa_id: 'w' + Math.random(), ts: Math.floor(Date.now() / 1000), ...extra }] }),
  });
  const r = await worker.fetch(req, env);
  assert.equal(r.status, 200);
}
const regra = (db, r) => db.prepare(`INSERT INTO auto_replies(account_id,keyword,match_mode,kind,body,url,method,active) VALUES(1,?,?,?,?,?,?,1)`)
  .run(r.keyword, r.match_mode || 'exact', r.kind || 'text', r.body || '', r.url || '', r.method || 'POST');

test('reconhece a palavra sem acento e sem maiúscula; a regra mais nova vale', () => {
  const rules = [
    { id: 1, active: 1, keyword: 'teste', match_mode: 'exact' },
    { id: 2, active: 1, keyword: 'preço, valor', match_mode: 'any_of' },
    { id: 3, active: 1, keyword: 'menu', match_mode: 'contains' },
    { id: 4, active: 0, keyword: 'teste', match_mode: 'exact' },
  ];
  assert.equal(matchRule(rules, '  TESTE ')?.id, 1);
  assert.equal(matchRule(rules, 'quero um teste'), null);
  assert.equal(matchRule(rules, 'qual o preco?')?.id, 2);
  assert.equal(matchRule(rules, 'me mostra o MENU')?.id, 3);
  assert.equal(matchRule([...rules, { id: 9, active: 1, keyword: 'teste', match_mode: 'exact' }], 'teste')?.id, 9);
});

test('lê a resposta do site em vários formatos', () => {
  assert.deepEqual(readReplies('{"reply":"Usuário: 123"}'), ['Usuário: 123']);
  assert.deepEqual(readReplies('{"replies":[{"message":"a"},{"message":"b"}]}'), ['a', 'b']);
  assert.deepEqual(readReplies('{"data":{"reply":"ok"}}'), ['ok']);
  assert.deepEqual(readReplies('texto puro', 'text/plain'), ['texto puro']);
  assert.deepEqual(readReplies('<html>erro</html>', 'text/html'), []);
  assert.deepEqual(readReplies(''), []);
});

test('manda ao site o mesmo formato do BotBot', () => {
  const p = sitePayload({ message: 'teste', senderName: 'Maria', senderPhone: '5521999990001', devicePhone: '5521911112222', deviceName: 'Loja', now: new Date(1688285165000) });
  assert.equal(p.appName, 'com.whatsapp');
  assert.equal(p.messageDateTime, 1688285165);
  assert.equal(p.senderMessage, 'teste');
  assert.equal(p.senderPhone, '5521999990001');
  assert.equal(p.devicePhone, '5521911112222');
  assert.equal(p.query.message, 'teste');
});

test('{nome} vira o primeiro nome; link do site só https', () => {
  assert.equal(fillName('Oi {nome}, tudo bem?', 'Maria Souza'), 'Oi Maria, tudo bem?');
  assert.equal(fillName('Oi {nome}!', ''), 'Oi!');
  assert.equal(validSiteUrl('http://painel.com/x'), '');
  assert.equal(validSiteUrl('https://painel.com/api/chatbot/abc'), 'https://painel.com/api/chatbot/abc');
});

test('palavra com texto pronto: responde quem mandou, só uma vez por minuto', async () => {
  const db = banco(), env = { DB: d1(db) };
  regra(db, { keyword: 'menu', body: 'Olá {nome}! Escolha: 1 planos, 2 suporte' });
  await chega(db, env, 'Menu');
  await chega(db, env, 'menu');   // repetiu logo depois: não responde de novo
  await chega(db, env, 'oi');     // não é palavra do robô
  assert.deepEqual(outs(db), ['Olá Maria! Escolha: 1 planos, 2 suporte']);
});

test('consulta o site (Sigma) e manda a resposta dele ao cliente', async () => {
  const db = banco(), env = { DB: d1(db) };
  regra(db, { keyword: 'teste', kind: 'site', url: 'https://painel.sigma.test/api/chatbot/abc' });
  const real = globalThis.fetch;
  let pedido;
  globalThis.fetch = async (url, init) => { pedido = { url, body: JSON.parse(init.body) }; return new Response('{"reply":"Seu teste: usuário 777, senha 888"}', { headers: { 'content-type': 'application/json' } }); };
  try { await chega(db, env, 'teste'); } finally { globalThis.fetch = real; }
  assert.equal(pedido.url, 'https://painel.sigma.test/api/chatbot/abc');
  assert.equal(pedido.body.senderMessage, 'teste');
  assert.equal(pedido.body.senderPhone, '5521999990001');
  assert.equal(pedido.body.deviceName, 'Loja Teste');
  assert.deepEqual(outs(db), ['Seu teste: usuário 777, senha 888']);
  const r = db.prepare('SELECT hits,last_status FROM auto_replies').get();
  assert.equal(r.hits, 1); assert.equal(r.last_status, 200);
});

test('site com erro: não manda nada ao cliente e guarda o erro', async () => {
  const db = banco(), env = { DB: d1(db) };
  regra(db, { keyword: 'teste', kind: 'site', url: 'https://painel.sigma.test/x' });
  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response('não encontrado', { status: 404 });
  try { await chega(db, env, 'teste'); } finally { globalThis.fetch = real; }
  assert.deepEqual(outs(db), []);
  assert.equal(db.prepare('SELECT last_status FROM auto_replies').get().last_status, 404);
});

test('nunca responde histórico nem mensagem enviada por nós', async () => {
  const db = banco(), env = { DB: d1(db) };
  regra(db, { keyword: 'teste', body: 'resposta' });
  await chega(db, env, 'teste', { history: true });
  await chega(db, env, 'teste', { from_me: true });
  assert.deepEqual(outs(db).filter(b => b === 'resposta'), []);
});

test('a ponte informa o número do próprio WhatsApp', async () => {
  const db = banco(), env = { DB: d1(db) };
  const r = await worker.fetch(new Request('https://crm.test/api/bridge/status', {
    method: 'POST', headers: { 'x-bridge-key': key(db), 'Content-Type': 'application/json' },
    body: JSON.stringify({ state: 'online', qr: '', phone: '5521911112222' }),
  }), env);
  assert.equal(r.status, 200);
  assert.equal(db.prepare('SELECT wa_phone FROM accounts WHERE id=1').get().wa_phone, '5521911112222');
});
