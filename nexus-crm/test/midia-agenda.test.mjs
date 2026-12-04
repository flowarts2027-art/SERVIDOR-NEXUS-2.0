// Testes de 04/12/2026: fotos/arquivos, tracinhos, agenda e ficha do cliente. Rodar: node --test nexus-crm/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../src/worker.js';
import { agendaRemindersFor, fillAgenda } from '../src/agenda.js';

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
function app(schema = ['../schema.sql']) {
  const db = new DatabaseSync(':memory:');
  for (const f of schema) db.exec(read(f));
  const env = { DB: d1(db), ADMIN_PASSWORD: 'senha-master-teste', ASSETS: { fetch: async () => new Response('ok') } };
  const jar = {};
  const call = async (who, path, method = 'GET', body) => {
    const headers = { 'Content-Type': 'application/json', Origin: 'https://crm.test' };
    if (jar[who]) headers.Cookie = jar[who];
    const r = await worker.fetch(new Request('https://crm.test' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env);
    const c = r.headers.get('set-cookie'); if (c) jar[who] = c.split(';')[0];
    const type = r.headers.get('content-type') || '';
    return { status: r.status, type, data: type.includes('json') ? await r.json() : new Uint8Array(await r.arrayBuffer()) };
  };
  const bridge = async (key, path, method = 'GET', body) => {
    const r = await worker.fetch(new Request('https://crm.test' + path, { method, headers: { 'x-bridge-key': key, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }), env);
    return { status: r.status, data: await r.json() };
  };
  const key = id => db.prepare('SELECT bridge_key FROM accounts WHERE id=?').get(id).bridge_key;
  return { db, env, call, bridge, key };
}
async function master(t) {
  assert.equal((await t.call('m', '/api/login', 'POST', { password: 'senha-master-teste' })).status, 200);
  await t.bridge(t.key(1), '/api/bridge/status', 'POST', { state: 'online', phone: '5521964816185' });
}
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test('foto que sai do CRM: fila da ponte, arquivo para a ponte e para o painel; outra conta não vê', async () => {
  const t = app(); await master(t);
  const lead = (await t.call('m', '/api/leads', 'POST', { name: 'Ana', phone: '21999990001' })).data.id;
  const up = await t.call('m', `/api/leads/${lead}/media`, 'POST', { name: 'foto.png', mime: 'image/png', data: PNG.toString('base64'), caption: 'Olha o cardápio' });
  assert.equal(up.status, 201);
  const out = (await t.bridge(t.key(1), '/api/bridge/outbox')).data.messages;
  assert.equal(out.length, 1); assert.equal(out[0].media_kind, 'image'); assert.equal(out[0].caption, 'Olha o cardápio');
  const f = (await t.bridge(t.key(1), '/api/bridge/media/' + out[0].media_id)).data;
  assert.equal(f.kind, 'image'); assert.deepEqual(Buffer.from(f.data, 'base64'), PNG);
  const pic = await t.call('m', '/api/media/' + out[0].media_id);
  assert.equal(pic.status, 200); assert.equal(pic.type, 'image/png'); assert.deepEqual(Buffer.from(pic.data), PNG);
  // outra conta não abre
  await t.call('m', '/api/accounts', 'POST', { username: 'amigo', password: '123456' });
  await t.call('a', '/api/login', 'POST', { username: 'amigo', password: '123456' });
  assert.equal((await t.call('a', '/api/media/' + out[0].media_id)).status, 404);
  assert.equal((await t.bridge(t.key(2), '/api/bridge/media/' + out[0].media_id)).status, 404);
  // arquivo grande demais é recusado
  const big = Buffer.alloc(2_000_000).toString('base64');
  assert.equal((await t.call('m', `/api/leads/${lead}/media`, 'POST', { name: 'x.bin', mime: 'application/zip', data: big })).status, 413);
});

test('foto que chega pela ponte aparece na conversa; tracinhos só sobem', async () => {
  const t = app(); await master(t);
  await t.bridge(t.key(1), '/api/bridge/inbound', 'POST', { messages: [{ phone: '5521988887777', name: 'Carla', body: '📷 Foto', wa_id: 'IN1', ts: Math.floor(Date.now() / 1000) }] });
  assert.equal((await t.bridge(t.key(1), '/api/bridge/media', 'POST', { wa_id: 'IN1', mime: 'image/png', name: '', data: PNG.toString('base64') })).status, 200);
  assert.equal((await t.bridge(t.key(1), '/api/bridge/media', 'POST', { wa_id: 'NAO-EXISTE', mime: 'image/png', data: PNG.toString('base64') })).status, 404);
  const lead = (await t.call('m', '/api/leads')).data.leads.find(l => l.phone === '5521988887777');
  const msgs = (await t.call('m', `/api/leads/${lead.id}/messages`)).data.messages;
  assert.equal(msgs[0].media_kind, 'image');
  // texto enviado: pendente → enviado → entregue → lido; não volta para trás
  await t.call('m', `/api/leads/${lead.id}/messages`, 'POST', { text: 'oi' });
  const [o] = (await t.bridge(t.key(1), '/api/bridge/outbox')).data.messages;
  await t.bridge(t.key(1), '/api/bridge/outbox/' + o.id, 'POST', { ok: true, wa_id: 'OUT1' });
  const st = async () => (await t.call('m', `/api/leads/${lead.id}/messages`)).data.messages.find(m => m.id === o.id).status;
  assert.equal(await st(), 'sent');
  await t.bridge(t.key(1), '/api/bridge/acks', 'POST', { items: [{ wa_id: 'OUT1', status: 'delivered' }] });
  assert.equal(await st(), 'delivered');
  await t.bridge(t.key(1), '/api/bridge/acks', 'POST', { items: [{ wa_id: 'OUT1', status: 'read' }] });
  await t.bridge(t.key(1), '/api/bridge/acks', 'POST', { items: [{ wa_id: 'OUT1', status: 'delivered' }] });
  assert.equal(await st(), 'read');
});

test('agenda: marca, avisa conflito, lembrete no WhatsApp e SIM confirma', async () => {
  const t = app(); await master(t);
  const lead = (await t.call('m', '/api/leads', 'POST', { name: 'Maria Souza', phone: '21999990002' })).data.id;
  const base = new Date(); base.setUTCDate(base.getUTCDate() + 1); base.setUTCHours(15, 0, 0, 0); // amanhã, 12h em Brasília
  const when = new Date(base.getTime() + 5 * 3600_000).toISOString();
  const a = await t.call('m', '/api/agenda', 'POST', { lead_id: lead, starts_at: when, minutes: 60, title: 'Limpeza de pele' });
  assert.equal(a.status, 201);
  assert.equal((await t.call('m', '/api/leads')).data.leads.find(l => l.id === lead).stage, 'agendado');
  // conflito
  const later = new Date(Date.parse(when) + 30 * 60_000).toISOString();
  const c = await t.call('m', '/api/agenda', 'POST', { name: 'Outro', starts_at: later });
  assert.equal(c.status, 409); assert.match(c.data.error, /Marcar mesmo assim/);
  assert.equal((await t.call('m', '/api/agenda', 'POST', { name: 'Outro', starts_at: later, force: true })).status, 201);
  // cliente novo pelo telefone vira contato
  assert.equal((await t.call('m', '/api/agenda', 'POST', { name: 'João', phone: '21 97777-6666', starts_at: new Date(Date.now() + 5 * 86400_000).toISOString() })).status, 201);
  assert.ok((await t.call('m', '/api/leads')).data.leads.some(l => l.phone === '5521977776666'));
  // lembrete (ligado, 24 h antes)
  assert.equal((await t.call('m', '/api/agenda/config', 'PUT', { enabled: true, hours: 24, message: 'Olá {nome}! Seu horário {servico}é dia {data} às {hora}. Responda SIM.' })).status, 200);
  const fakeNow = base;
  const r = await agendaRemindersFor(t.env, 1, fakeNow);
  assert.equal(r.sent, 1);
  const out = (await t.bridge(t.key(1), '/api/bridge/outbox')).data.messages;
  assert.match(out[0].body, /^Olá Maria! Seu horário \(Limpeza de pele\) é dia \d\d\/\d\d às \d\d:\d\d\. Responda SIM\.$/);
  assert.equal((await agendaRemindersFor(t.env, 1, fakeNow)).sent, 0); // não repete
  // responde SIM
  await t.bridge(t.key(1), '/api/bridge/inbound', 'POST', { messages: [{ phone: '5521999990002', name: 'Maria', body: 'Sim!', wa_id: 'R1', ts: Math.floor(Date.now() / 1000) }] });
  const list = (await t.call('m', `/api/agenda?lead_id=${lead}`)).data.appointments;
  assert.equal(list[0].status, 'confirmado');
});

test('mensagem do lembrete da agenda', () => {
  const txt = fillAgenda('Olá {nome}! {servico}dia {data} às {hora}.', { name: 'Ana Paula', title: '', starts_at: '2026-12-10T13:30:00.000Z' });
  assert.equal(txt, 'Olá Ana! dia 10/12 às 10:30.');
});

test('ficha do cliente: salva e-mail, CPF, aniversário, endereço e origem; recusa e-mail errado', async () => {
  const t = app(); await master(t);
  const lead = (await t.call('m', '/api/leads', 'POST', { name: 'Bia', phone: '21999990003' })).data.id;
  assert.equal((await t.call('m', `/api/leads/${lead}`, 'PUT', { email: 'BIA@Email.com', document: '123.456.789-00', birthday: '1990-05-20', address: 'Rua A, 10', source: 'Instagram' })).status, 200);
  const l = (await t.call('m', '/api/leads')).data.leads.find(x => x.id === lead);
  assert.deepEqual([l.email, l.document, l.birthday, l.address, l.source], ['bia@email.com', '123.456.789-00', '1990-05-20', 'Rua A, 10', 'Instagram']);
  assert.equal((await t.call('m', `/api/leads/${lead}`, 'PUT', { email: 'sem-arroba' })).status, 400);
});

test('banco antigo ganha as colunas novas sozinho', async () => {
  const t = app(['./schema-antigo.sql', '../migrate-contas.sql', '../schema.sql']);
  await t.call('m', '/api/login', 'POST', { password: 'senha-master-teste' });
  const r = await t.call('m', '/api/leads');
  assert.equal(r.status, 200);
});

test('grupos: entram com o nome, dá para achar, robô não responde e o envio vai para o grupo', async () => {
  const t = app(); await master(t);
  await t.bridge(t.key(1), '/api/bridge/groups', 'POST', { groups: [{ jid: '120363111222333@g.us', name: 'Clientes VIP' }, { jid: 'invalido', name: 'x' }] });
  await t.bridge(t.key(1), '/api/bridge/inbound', 'POST', { messages: [{ phone: '120363111222333', jid: '120363111222333@g.us', name: 'Clientes VIP', body: 'Ana: bom dia', wa_id: 'G1', ts: Math.floor(Date.now() / 1000) }] });
  const leads = (await t.call('m', '/api/leads')).data.leads.filter(l => l.jid.endsWith('@g.us'));
  assert.equal(leads.length, 1); assert.equal(leads[0].name, 'Clientes VIP');
  // nome do grupo mudou
  await t.bridge(t.key(1), '/api/bridge/info', 'POST', { items: [{ id: leads[0].id, name: 'Clientes VIP 2026' }] });
  assert.equal((await t.call('m', '/api/leads')).data.leads.find(l => l.id === leads[0].id).name, 'Clientes VIP 2026');
  await t.call('m', `/api/leads/${leads[0].id}/messages`, 'POST', { text: 'Bom dia, grupo!' });
  const out = (await t.bridge(t.key(1), '/api/bridge/outbox')).data.messages;
  assert.equal(out.length, 1); assert.equal(out[0].jid, '120363111222333@g.us');
});

test('contato e áudio gravado: vão para a fila com o tipo certo', async () => {
  const t = app(); await master(t);
  const lead = (await t.call('m', '/api/leads', 'POST', { name: 'Ana', phone: '21999990009' })).data.id;
  const vc = 'BEGIN:VCARD\nVERSION:3.0\nFN:João Silva\nTEL;type=CELL;waid=5521988887777:+5521988887777\nEND:VCARD';
  assert.equal((await t.call('m', `/api/leads/${lead}/media`, 'POST', { name: 'João Silva', mime: 'text/vcard', data: Buffer.from(vc).toString('base64') })).status, 201);
  assert.equal((await t.call('m', `/api/leads/${lead}/media`, 'POST', { name: 'audio.webm', mime: 'audio/webm;codecs=opus', data: Buffer.from('abc').toString('base64') })).status, 201);
  const out = (await t.bridge(t.key(1), '/api/bridge/outbox')).data.messages;
  assert.deepEqual(out.map(m => [m.media_kind, m.body, m.caption]), [['contact', '👤 Contato: João Silva', ''], ['audio', '🎤 Áudio', '']]);
  const f = (await t.bridge(t.key(1), '/api/bridge/media/' + out[1].media_id)).data;
  assert.equal(f.mime, 'audio/webm;codecs=opus');
});

test('catálogo, Pix, Cobrar e enquete pelo clipe', async () => {
  const t = app(); await master(t);
  const lead = (await t.call('m', '/api/leads', 'POST', { name: 'Ana', phone: '21999990010' })).data.id;
  // Pix sem dados configurados avisa
  assert.match((await t.call('m', `/api/leads/${lead}/pix`, 'POST', {})).data.error, /Configure seus dados Pix/);
  assert.equal((await t.call('m', '/api/settings', 'PUT', { company_name: 'Loja', pix_key: 'loja@email.com', receiver_name: 'LOJA TESTE', receiver_city: 'MAGE' })).status, 200);
  assert.equal((await t.call('m', `/api/leads/${lead}/pix`, 'POST', {})).status, 201);
  assert.equal((await t.call('m', `/api/leads/${lead}/pix`, 'POST', { charge: true })).status, 400);
  assert.equal((await t.call('m', `/api/leads/${lead}/pix`, 'POST', { charge: true, amount: 5000, description: 'Mensalidade' })).status, 201);
  // catálogo com foto
  assert.equal((await t.call('m', '/api/catalogo', 'POST', { name: 'Ração 15 kg', price: 18990, description: 'Cães adultos', photo: PNG.toString('base64'), photo_mime: 'image/png' })).status, 201);
  const prod = (await t.call('m', '/api/catalogo')).data.products[0];
  assert.ok(prod.media_id);
  assert.equal((await t.call('m', `/api/leads/${lead}/catalogo/${prod.id}`, 'POST', {})).status, 201);
  // enquete
  const poll = { name: 'Qual horário?', options: ['Manhã', 'Tarde'], multiple: false };
  assert.equal((await t.call('m', `/api/leads/${lead}/media`, 'POST', { name: poll.name, mime: 'application/x-wa-poll', data: Buffer.from(JSON.stringify(poll)).toString('base64') })).status, 201);
  const out = (await t.bridge(t.key(1), '/api/bridge/outbox')).data.messages;
  assert.match(out[0].body, /Pix para pagamento[\s\S]*loja@email\.com[\s\S]*000201/);
  assert.match(out[1].body, /Cobrança: Mensalidade[\s\S]*R\$\s?50,00[\s\S]*540550\.00/);
  assert.equal(out[2].media_kind, 'image'); assert.match(out[2].caption, /\*Ração 15 kg\*\nR\$\s?189,90\nCães adultos/);
  assert.equal(out[3].media_kind, 'poll'); assert.equal(out[3].caption, '');
  // foto do catálogo não some na limpeza
  t.db.prepare("UPDATE media SET created_at='2020-01-01T00:00:00Z'").run();
  const { cleanOldMedia } = await import('../src/midia.js');
  await cleanOldMedia(t.env);
  assert.ok(t.db.prepare('SELECT 1 FROM media WHERE id=?').get(prod.media_id));
});

test('barra lateral: fixar/favoritar/arquivar, status dos contatos, meu status e galeria', async () => {
  const t = app(); await master(t);
  const lead = (await t.call('m', '/api/leads', 'POST', { name: 'Ana', phone: '21999990011' })).data.id;
  assert.equal((await t.call('m', `/api/leads/${lead}`, 'PUT', { pinned: 1, favorite: 1, archived: 1 })).status, 200);
  const l = (await t.call('m', '/api/leads')).data.leads.find(x => x.id === lead);
  assert.deepEqual([l.pinned, l.favorite, l.archived, l.name], [1, 1, 1, 'Ana']);
  // status que chega da ponte
  const now = Math.floor(Date.now() / 1000);
  await t.bridge(t.key(1), '/api/bridge/status-posts', 'POST', { items: [{ wa_id: 'S1', phone: '5521999990011', name: 'Ana', body: 'Promoção hoje', kind: 'text', ts: now }, { wa_id: 'S2', phone: '5521999990011', body: '', kind: 'image', ts: now }, { wa_id: 'OLD', phone: '5521999990011', body: 'velho', ts: now - 90000 }] });
  assert.equal((await t.bridge(t.key(1), '/api/bridge/status-media', 'POST', { wa_id: 'S2', mime: 'image/png', data: PNG.toString('base64') })).status, 200);
  let st = (await t.call('m', '/api/status')).data;
  assert.equal(st.others.length, 2); assert.equal(st.others[0].lead_id, lead); assert.equal(st.others[1].media_kind, 'image');
  // meu status
  assert.equal((await t.call('m', '/api/status', 'POST', {})).status, 400);
  assert.equal((await t.call('m', '/api/status', 'POST', { text: 'Bom dia!', bg: '#1663e0' })).status, 201);
  const out = (await t.bridge(t.key(1), '/api/bridge/status-out')).data;
  assert.equal(out.posts.length, 1); assert.equal(out.posts[0].bg, '#1663e0'); assert.ok(out.recipients.includes('5521999990011@s.whatsapp.net'));
  await t.bridge(t.key(1), '/api/bridge/status-out/' + out.posts[0].id, 'POST', { ok: true, wa_id: 'MY1' });
  st = (await t.call('m', '/api/status')).data;
  assert.equal(st.mine[0].state, 'sent');
  // galeria
  await t.call('m', `/api/leads/${lead}/media`, 'POST', { name: 'f.png', mime: 'image/png', data: PNG.toString('base64') });
  await t.call('m', `/api/leads/${lead}/media`, 'POST', { name: 'contrato.pdf', mime: 'application/pdf', data: PNG.toString('base64') });
  assert.equal((await t.call('m', '/api/media-list?kind=image')).data.items.length, 1);
  assert.equal((await t.call('m', '/api/media-list?kind=document')).data.items[0].name, 'contrato.pdf');
  // limpeza de 24 horas
  t.db.prepare("UPDATE statuses SET created_at='2020-01-01T00:00:00Z'").run();
  const { cleanStatuses } = await import('../src/status.js');
  await cleanStatuses(t.env);
  assert.equal(t.db.prepare('SELECT COUNT(*) n FROM statuses').get().n, 0);
});
