/* Robô de respostas automáticas (03/12/2026).
   O cliente manda uma palavra ("teste", "menu") e o robô responde sozinho.
   Dois tipos:
   - texto: manda uma mensagem pronta;
   - site: consulta um link (ex.: painel Sigma) e manda a resposta que o site devolver.
   O formato enviado ao site é o mesmo do BotBot, para os links que já funcionam lá
   (como o do Sigma) funcionarem aqui sem mudar nada.
   O robô só RESPONDE quem escreveu. Nunca inicia conversa nem manda em massa. */

const MODES = ['exact', 'contains', 'any_of'];
const KINDS = ['text', 'site'];
const COOLDOWN_MS = 60_000;     // a mesma palavra do mesmo contato não dispara 2 vezes em 1 minuto
const SITE_TIMEOUT_MS = 12_000;

const clean = (v, n = 255) => String(v ?? '').trim().slice(0, n);
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const fail = (message, status = 400) => json({ error: message }, status);

/* Sem acento, minúsculo, espaços simples: "Ação" = "acao" */
export function normalize(text) {
  return String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/* A regra mais nova vale quando duas usam a mesma palavra */
export function matchRule(rules, message) {
  const msg = normalize(message);
  if (!msg) return null;
  const sorted = [...rules].filter(r => r.active).sort((a, b) => b.id - a.id);
  for (const r of sorted) {
    const words = r.match_mode === 'any_of'
      ? String(r.keyword).split(',').map(normalize).filter(Boolean)
      : [normalize(r.keyword)].filter(Boolean);
    if (!words.length) continue;
    if (r.match_mode === 'exact' ? words.includes(msg) : words.some(w => msg.includes(w))) return r;
  }
  return null;
}

/* {nome} vira o primeiro nome do contato */
export function fillName(text, name) {
  const first = clean(name, 150).split(/\s+/)[0] || '';
  return String(text).replace(/\{nome\}/gi, first).replace(/\s+([,.!?])/g, '$1').trim();
}

/* O que mandamos ao site: formato do BotBot + campos do AutoResponder (aceito por vários painéis) */
export function sitePayload({ message, senderName, senderPhone, devicePhone, deviceName, ruleId, now = new Date() }) {
  return {
    appName: 'com.whatsapp',
    messageDateTime: Math.floor(now.getTime() / 1000),
    devicePhone: devicePhone || '',
    deviceName: deviceName || 'Nexus CRM',
    senderName: senderName || '',
    senderMessage: message,
    senderPhone: senderPhone || '',
    userAgent: 'NexusCRM',
    appPackageName: 'com.whatsapp',
    messengerPackageName: 'com.whatsapp',
    query: { sender: senderName || senderPhone || '', message, isGroup: false, groupParticipant: '', ruleId: ruleId || 0, isTestMessage: false },
  };
}

/* Tira o texto da resposta do site. Aceita {reply}, {message}, {replies:[{message}]}, {data:{reply}} ou texto puro. */
export function readReplies(raw, contentType = '') {
  const text = String(raw ?? '').trim();
  if (!text) return [];
  let data;
  try { data = JSON.parse(text); } catch {
    return /html/i.test(contentType) || /^</.test(text) ? [] : [text.slice(0, 4000)];
  }
  const out = [];
  const take = v => { if (typeof v === 'string' && v.trim()) out.push(v.trim().slice(0, 4000)); };
  const walk = d => {
    if (!d) return;
    if (typeof d === 'string') return take(d);
    if (Array.isArray(d)) return d.forEach(walk);
    if (typeof d !== 'object') return;
    if (typeof d.reply === 'string') return take(d.reply);
    if (Array.isArray(d.replies)) return d.replies.forEach(x => take(typeof x === 'string' ? x : x?.message || x?.text));
    if (typeof d.message === 'string') return take(d.message);
    if (typeof d.text === 'string') return take(d.text);
    if (d.data) return walk(d.data);
  };
  walk(data);
  return out.slice(0, 5);
}

export function validSiteUrl(v) {
  const s = clean(v, 1000);
  let u;
  try { u = new URL(s); } catch { return ''; }
  return u.protocol === 'https:' ? u.toString() : '';
}

/* Chama o site e devolve { status, replies } */
export async function callSite(rule, info, fetchImpl = fetch) {
  const payload = sitePayload({ ...info, ruleId: rule.id });
  let target = rule.url, init;
  if (rule.method === 'GET') {
    const u = new URL(rule.url);
    for (const [k, v] of Object.entries(payload)) if (typeof v !== 'object') u.searchParams.set(k, String(v));
    target = u.toString();
    init = { method: 'GET' };
  } else {
    init = { method: 'POST', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json, text/plain' }, body: JSON.stringify(payload) };
  }
  try {
    const res = await fetchImpl(target, { ...init, redirect: 'follow', signal: AbortSignal.timeout(SITE_TIMEOUT_MS) });
    const raw = await res.text();
    return { status: res.status, replies: res.ok ? readReplies(raw, res.headers.get('content-type') || '') : [], raw: raw.slice(0, 500) };
  } catch (e) {
    return { status: 0, replies: [], raw: e.name === 'TimeoutError' ? 'O site demorou demais para responder.' : 'Não consegui falar com o site.' };
  }
}

async function rulesFor(env, acc) {
  return (await env.DB.prepare('SELECT * FROM auto_replies WHERE account_id=? ORDER BY id DESC').bind(acc).all()).results;
}

/* Chamado quando chega uma mensagem NOVA de um contato (não histórico, não enviada por nós).
   queue(phone, text) coloca a resposta na fila da ponte. Retorna quantas respostas foram para a fila. */
export async function onIncoming(env, acc, { phone, name, body }, queue, fetchImpl = fetch, now = new Date()) {
  const rules = await rulesFor(env, acc);
  if (!rules.length) return 0;
  const rule = matchRule(rules, body);
  if (!rule) return 0;

  const hit = await env.DB.prepare('SELECT at FROM auto_reply_hits WHERE rule_id=? AND phone=?').bind(rule.id, phone).first();
  if (hit && now.getTime() - Date.parse(hit.at) < COOLDOWN_MS) return 0;
  await env.DB.prepare('INSERT INTO auto_reply_hits(account_id,rule_id,phone,at) VALUES(?,?,?,?) ON CONFLICT(rule_id,phone) DO UPDATE SET at=excluded.at')
    .bind(acc, rule.id, phone, now.toISOString()).run();

  let replies = [], status = 200, raw = '';
  if (rule.kind === 'text') {
    replies = [fillName(rule.body, name)].filter(Boolean);
  } else {
    const acct = await env.DB.prepare('SELECT company_name, wa_phone FROM accounts WHERE id=?').bind(acc).first();
    ({ status, replies, raw } = await callSite(rule, {
      message: body, senderName: name, senderPhone: phone,
      devicePhone: acct?.wa_phone || '', deviceName: acct?.company_name || '', now,
    }, fetchImpl));
  }
  await env.DB.prepare('UPDATE auto_replies SET hits=hits+1, last_at=?, last_status=?, last_info=? WHERE id=?')
    .bind(now.toISOString(), status, replies.length ? '' : clean(raw, 300), rule.id).run();
  for (const r of replies) await queue(phone, r);
  return replies.length;
}

function validRule(x) {
  const keyword = clean(x.keyword, 300);
  const match_mode = MODES.includes(x.match_mode) ? x.match_mode : 'exact';
  const kind = KINDS.includes(x.kind) ? x.kind : 'text';
  const body = clean(x.body, 4000);
  const method = x.method === 'GET' ? 'GET' : 'POST';
  const url = kind === 'site' ? validSiteUrl(x.url) : '';
  if (!keyword) throw Error('Digite a palavra que inicia a resposta.');
  if (kind === 'text' && !body) throw Error('Preencha o texto da resposta.');
  if (kind === 'site' && !url) throw Error('Link inválido: precisa começar com https://');
  return { keyword, match_mode, kind, body: kind === 'text' ? body : '', url, method, active: x.active === false ? 0 : 1 };
}

/* Rotas do painel. Retorna null se a rota não for do robô. */
export async function roboApi(req, env, url, acc, fetchImpl = fetch) {
  const p = url.pathname, m = req.method;
  if (!p.startsWith('/api/robo')) return null;
  const input = async () => { try { return await req.json(); } catch { throw Error('JSON inválido.'); } };

  if (p === '/api/robo' && m === 'GET') return json({ rules: await rulesFor(env, acc) });
  if (p === '/api/robo' && m === 'POST') {
    const r = validRule(await input());
    const out = await env.DB.prepare('INSERT INTO auto_replies(account_id,keyword,match_mode,kind,body,url,method,active) VALUES(?,?,?,?,?,?,?,?)')
      .bind(acc, r.keyword, r.match_mode, r.kind, r.body, r.url, r.method, r.active).run();
    return json({ ok: true, id: out.meta.last_row_id }, 201);
  }
  // Testar um link antes de salvar (não manda nada a ninguém)
  if (p === '/api/robo/testar' && m === 'POST') {
    const x = await input();
    const link = validSiteUrl(x.url);
    if (!link) throw Error('Link inválido: precisa começar com https://');
    const acct = await env.DB.prepare('SELECT company_name, wa_phone FROM accounts WHERE id=?').bind(acc).first();
    const r = await callSite({ id: 0, url: link, method: x.method === 'GET' ? 'GET' : 'POST' }, {
      message: clean(x.message, 300) || 'teste', senderName: 'Teste do CRM', senderPhone: '5521900000000',
      devicePhone: acct?.wa_phone || '', deviceName: acct?.company_name || '',
    }, fetchImpl);
    return json({ status: r.status, replies: r.replies, raw: r.replies.length ? '' : r.raw });
  }
  const rm = p.match(/^\/api\/robo\/(\d+)$/);
  if (!rm) return fail('Rota não encontrada.', 404);
  const id = Number(rm[1]);
  const old = await env.DB.prepare('SELECT * FROM auto_replies WHERE id=? AND account_id=?').bind(id, acc).first();
  if (!old) return fail('Resposta não encontrada.', 404);
  if (m === 'PUT') {
    const x = await input();
    if (Object.keys(x).length === 1 && 'active' in x) {
      await env.DB.prepare('UPDATE auto_replies SET active=? WHERE id=?').bind(x.active ? 1 : 0, id).run();
      return json({ ok: true });
    }
    const r = validRule(x);
    await env.DB.prepare('UPDATE auto_replies SET keyword=?,match_mode=?,kind=?,body=?,url=?,method=?,active=? WHERE id=?')
      .bind(r.keyword, r.match_mode, r.kind, r.body, r.url, r.method, r.active, id).run();
    return json({ ok: true });
  }
  if (m === 'DELETE') {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM auto_reply_hits WHERE rule_id=?').bind(id),
      env.DB.prepare('DELETE FROM auto_replies WHERE id=?').bind(id),
    ]);
    return json({ ok: true });
  }
  return fail('Rota não encontrada.', 404);
}
