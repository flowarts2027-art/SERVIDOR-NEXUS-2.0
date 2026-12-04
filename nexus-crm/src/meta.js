/* API oficial da Meta — WhatsApp Cloud API (04/12/2026).
   Cada conta escolhe como conecta o WhatsApp: QR Code (ponte na Square Cloud) ou API oficial.
   Na API oficial, o cliente cola os dados do app dele na Meta (ID do número, ID da conta WhatsApp e token).
   O token fica guardado criptografado. A Meta avisa as mensagens e os tracinhos no webhook da conta. */
import { saveInbound, leadByPhone } from './crm.js';
import { saveMedia, toBase64, kindOf } from './midia.js';

export const GRAPH = 'https://graph.facebook.com/v21.0';
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const fail = (message, status = 400) => json({ error: message }, status);
const clean = (v, n = 255) => String(v ?? '').trim().slice(0, n);
const enc = new TextEncoder(), dec = new TextDecoder();
const hexOf = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const rand = n => hexOf(crypto.getRandomValues(new Uint8Array(n)));

/* ---------- Segredo guardado criptografado (AES-GCM, chave tirada da senha master) ---------- */
async function key(env) {
  const raw = await crypto.subtle.digest('SHA-256', enc.encode(String(env.ADMIN_PASSWORD || '') + ':meta-token'));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function seal(env, text) {
  if (!text) return '';
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const c = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(env), enc.encode(text));
  return toBase64(iv) + '.' + toBase64(new Uint8Array(c));
}
export async function unseal(env, box) {
  if (!box) return '';
  try {
    const [iv, c] = box.split('.').map(b => Uint8Array.from(atob(b), ch => ch.charCodeAt(0)));
    return dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await key(env), c));
  } catch { return ''; }
}

export async function cloudAccount(env, acc) {
  return env.DB.prepare('SELECT id,wa_mode,cloud_phone_id,cloud_waba_id,cloud_token,cloud_secret,cloud_verify,cloud_hook,cloud_ok,cloud_number,cloud_name FROM accounts WHERE id=?').bind(acc).first();
}
async function graph(env, a, path, opts = {}) {
  const token = await unseal(env, a.cloud_token);
  if (!token) throw Error('Falta o token da API oficial.');
  const r = await fetch(GRAPH + path, { ...opts, headers: { Authorization: 'Bearer ' + token, ...(opts.headers || {}) } });
  const x = await r.json().catch(() => ({}));
  if (!r.ok || x.error) throw Object.assign(Error(friendly(x.error)), { code: x.error?.code });
  return x;
}
export function friendly(e = {}) {
  const c = Number(e.code);
  if (c === 131047) return 'Passaram 24 horas desde a última mensagem do cliente. Pela API oficial, só dá para mandar um modelo aprovado.';
  if (c === 190) return 'O token da Meta venceu ou está errado. Gere um token novo e salve de novo.';
  if (c === 131026) return 'Este número não tem WhatsApp ou não pode receber mensagens.';
  if (c === 131030) return 'Número fora da lista de teste do app da Meta. Adicione o número no painel da Meta ou publique o app.';
  if (c === 100) return 'ID do número ou da conta errado: ' + (e.message || '');
  return e.error_user_msg || e.message || 'A Meta recusou a mensagem.';
}

/* ---------- Painel: configurar ---------- */
export async function cloudApi(req, env, url, acc, input) {
  const p = url.pathname, m = req.method;
  if (!p.startsWith('/api/whatsapp/cloud') && p !== '/api/whatsapp/mode') return null;
  let a = await cloudAccount(env, acc);
  if (!a) return fail('Conta não encontrada.', 404);
  if (!a.cloud_hook || !a.cloud_verify) {
    await env.DB.prepare('UPDATE accounts SET cloud_hook=?, cloud_verify=? WHERE id=?').bind(a.cloud_hook || rand(16), a.cloud_verify || rand(12), acc).run();
    a = await cloudAccount(env, acc);
  }
  const info = () => ({ mode: a.wa_mode || 'qr', phone_id: a.cloud_phone_id || '', waba_id: a.cloud_waba_id || '', has_token: !!a.cloud_token, has_secret: !!a.cloud_secret,
    verify_token: a.cloud_verify, webhook_url: `${url.origin}/api/meta/webhook/${a.cloud_hook}`, ok: !!a.cloud_ok, number: a.cloud_number || '', name: a.cloud_name || '' });

  if (p === '/api/whatsapp/cloud' && m === 'GET') return json(info());
  if (p === '/api/whatsapp/mode' && m === 'POST') {
    const x = await input(req), mode = x.mode === 'cloud' ? 'cloud' : 'qr';
    if (mode === 'cloud' && !a.cloud_ok) return fail('Antes, salve e teste os dados da API oficial.');
    await env.DB.prepare('UPDATE accounts SET wa_mode=? WHERE id=?').bind(mode, acc).run();
    return json({ ok: true, mode });
  }
  if (p === '/api/whatsapp/cloud' && m === 'PUT') {
    const x = await input(req);
    const phoneId = clean(x.phone_id, 40).replace(/\D/g, ''), waba = clean(x.waba_id, 40).replace(/\D/g, '');
    if (!phoneId) return fail('Cole o "Identificação do número de telefone" (Phone number ID).');
    const token = clean(x.token, 1000), secret = clean(x.app_secret, 200);
    await env.DB.prepare('UPDATE accounts SET cloud_phone_id=?, cloud_waba_id=?, cloud_token=COALESCE(?,cloud_token), cloud_secret=COALESCE(?,cloud_secret), cloud_ok=0 WHERE id=?')
      .bind(phoneId, waba, token ? await seal(env, token) : null, secret ? await seal(env, secret) : null, acc).run();
    a = await cloudAccount(env, acc);
    try {
      const n = await graph(env, a, `/${phoneId}?fields=display_phone_number,verified_name,quality_rating`);
      if (waba) { try { await graph(env, a, `/${waba}/subscribed_apps`, { method: 'POST' }); } catch {} }
      await env.DB.prepare('UPDATE accounts SET cloud_ok=1, cloud_number=?, cloud_name=? WHERE id=?').bind(String(n.display_phone_number || ''), String(n.verified_name || ''), acc).run();
      a = await cloudAccount(env, acc);
      return json({ ...info(), tested: true });
    } catch (e) { return fail('A Meta não aceitou: ' + e.message); }
  }
  if (p === '/api/whatsapp/cloud/templates' && m === 'GET') {
    if (!a.cloud_waba_id) return fail('Falta o ID da conta do WhatsApp Business (WABA).');
    try {
      const r = await graph(env, a, `/${a.cloud_waba_id}/message_templates?fields=name,language,status,components&limit=100`);
      return json({ templates: (r.data || []).filter(t => t.status === 'APPROVED').map(t => {
        const body = (t.components || []).find(c => c.type === 'BODY')?.text || '';
        return { name: t.name, language: t.language, body, params: (body.match(/\{\{\d+\}\}/g) || []).length };
      }) });
    } catch (e) { return fail(e.message); }
  }
  return fail('Rota não encontrada.', 404);
}

/* Modelo aprovado (fora das 24 horas) */
export async function sendTemplate(env, acc, lead, x) {
  const a = await cloudAccount(env, acc);
  if (a?.wa_mode !== 'cloud' || !a.cloud_ok) throw Error('Modelos só funcionam com a API oficial conectada.');
  const params = (Array.isArray(x.params) ? x.params : []).map(v => ({ type: 'text', text: clean(v, 1000) || '-' }));
  const payload = { messaging_product: 'whatsapp', to: lead.phone, type: 'template',
    template: { name: clean(x.name, 512), language: { code: clean(x.language, 20) || 'pt_BR' }, components: params.length ? [{ type: 'body', parameters: params }] : [] } };
  const r = await graph(env, a, `/${a.cloud_phone_id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  const text = clean(x.preview, 4000) || ('📋 Modelo: ' + x.name);
  await env.DB.prepare("INSERT INTO messages(lead_id,direction,body,status,wa_id,created_at) VALUES(?,'out',?,'sent',?,?)").bind(lead.id, text, r.messages?.[0]?.id || null, new Date().toISOString()).run();
  await env.DB.prepare('UPDATE leads SET last_message=?,last_at=? WHERE id=?').bind(text.slice(0, 300), new Date().toISOString(), lead.id).run();
}

/* ---------- Envio: manda o que está na fila da conta ---------- */
async function uploadMedia(env, a, row) {
  const bytes = new Uint8Array(row.data);
  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('type', row.mime.split(';')[0]);
  form.append('file', new Blob([bytes], { type: row.mime.split(';')[0] }), row.name || 'arquivo');
  return (await graph(env, a, `/${a.cloud_phone_id}/media`, { method: 'POST', body: form })).id;
}
function vcardToContact(v, name) {
  const fn = (v.match(/^FN:(.*)$/m) || [])[1] || name || 'Contato';
  const d = ((v.match(/waid=(\d+)/) || [])[1] || ((v.match(/TEL[^:]*:([+\d ()-]+)/) || [])[1] || '').replace(/\D/g, ''));
  return { name: { formatted_name: fn, first_name: fn.split(' ')[0] }, phones: d ? [{ phone: '+' + d, wa_id: d, type: 'CELL' }] : [] };
}
export async function buildPayload(env, a, m, media) {
  const base = { messaging_product: 'whatsapp', recipient_type: 'individual', to: m.phone };
  if (!media) return { ...base, type: 'text', text: { body: m.body, preview_url: true } };
  const kind = kindOf(media.mime), caption = m.caption || undefined;
  if (kind === 'contact') return { ...base, type: 'contacts', contacts: [vcardToContact(new TextDecoder().decode(new Uint8Array(media.data)), media.name)] };
  if (kind === 'poll') {
    const poll = JSON.parse(new TextDecoder().decode(new Uint8Array(media.data)));
    const opts = poll.options.slice(0, 10).map((o, i) => ({ id: 'op' + (i + 1), title: String(o).slice(0, 20) }));
    return opts.length <= 3
      ? { ...base, type: 'interactive', interactive: { type: 'button', body: { text: poll.name }, action: { buttons: opts.map(o => ({ type: 'reply', reply: o })) } } }
      : { ...base, type: 'interactive', interactive: { type: 'list', body: { text: poll.name }, action: { button: 'Ver opções', sections: [{ title: 'Opções', rows: opts }] } } };
  }
  if (kind === 'audio' && /webm/.test(media.mime)) throw Error('A API oficial não aceita o áudio gravado no navegador. Envie um arquivo MP3 ou OGG pelo clipe.');
  const id = await uploadMedia(env, a, media);
  if (kind === 'image' && media.mime === 'image/webp' && media.name === 'figurinha.webp') return { ...base, type: 'sticker', sticker: { id } };
  if (kind === 'image') return { ...base, type: 'image', image: { id, caption } };
  if (kind === 'video') return { ...base, type: 'video', video: { id, caption } };
  if (kind === 'audio') return { ...base, type: 'audio', audio: { id } };
  return { ...base, type: 'document', document: { id, filename: media.name || 'arquivo', caption } };
}
export async function cloudFlush(env, acc) {
  let a; try { a = await cloudAccount(env, acc); } catch { return 0; }
  if (a?.wa_mode !== 'cloud' || !a.cloud_ok) return 0;
  const rows = (await env.DB.prepare(`SELECT m.id, m.body, m.media_id, l.phone, l.jid FROM messages m JOIN leads l ON l.id=m.lead_id
    WHERE l.account_id=? AND m.direction='out' AND m.status='pending' ORDER BY m.id LIMIT 20`).bind(acc).all()).results;
  let sent = 0;
  for (const m of rows) {
    const took = await env.DB.prepare("UPDATE messages SET status='sending' WHERE id=? AND status='pending'").bind(m.id).run();
    if (!took.meta.changes) continue;
    try {
      if (!/^\d{10,15}$/.test(m.phone) || String(m.jid).endsWith('@g.us') || String(m.jid).endsWith('@lid')) throw Error('A API oficial só manda para números de telefone (não para grupos nem números escondidos).');
      const media = m.media_id ? await env.DB.prepare('SELECT mime,name,data FROM media WHERE id=?').bind(m.media_id).first() : null;
      if (media) m.caption = /^(📷 Foto|🎬 Vídeo|🎤 Áudio|📄 Documento|👤 Contato|📊 Enquete)/.test(m.body) ? '' : m.body;
      const payload = await buildPayload(env, a, m, media);
      const r = await graph(env, a, `/${a.cloud_phone_id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      await env.DB.prepare("UPDATE messages SET status='sent', wa_id=? WHERE id=?").bind(r.messages?.[0]?.id || null, m.id).run();
      sent++;
    } catch (e) {
      await env.DB.prepare("UPDATE messages SET status='failed', error=? WHERE id=?").bind(clean(e.message, 300), m.id).run();
    }
  }
  return sent;
}
export async function runCloud(env) {
  let r;
  try { r = await env.DB.prepare("SELECT id FROM accounts WHERE active=1 AND wa_mode='cloud' AND cloud_ok=1").all(); } catch { return; }
  for (const x of r.results) { try { await cloudFlush(env, x.id); } catch (e) { console.error('cloud', x.id, e); } }
}

/* ---------- Webhook da Meta ---------- */
function textOf(msg) {
  const t = msg.type;
  if (t === 'text') return msg.text?.body || '';
  if (t === 'image') return '📷 Foto' + (msg.image?.caption ? ': ' + msg.image.caption : '');
  if (t === 'video') return '🎬 Vídeo' + (msg.video?.caption ? ': ' + msg.video.caption : '');
  if (t === 'audio') return '🎤 Áudio';
  if (t === 'document') return '📄 Documento: ' + (msg.document?.filename || '');
  if (t === 'sticker') return '🙂 Figurinha';
  if (t === 'location') return '📍 Localização' + (msg.location?.name ? ': ' + msg.location.name : '');
  if (t === 'contacts') return '👤 Contato: ' + (msg.contacts?.[0]?.name?.formatted_name || '');
  if (t === 'button') return msg.button?.text || '';
  if (t === 'interactive') return msg.interactive?.button_reply?.title || msg.interactive?.list_reply?.title || '';
  if (t === 'reaction') return '';
  return '';
}
async function verifySignature(env, a, req, raw) {
  const secret = await unseal(env, a.cloud_secret);
  if (!secret) return true;   // sem segredo do app configurado, aceita (o endereço do webhook já é secreto)
  const sig = (req.headers.get('x-hub-signature-256') || '').replace(/^sha256=/, '');
  const k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return sig === hexOf(await crypto.subtle.sign('HMAC', k, enc.encode(raw)));
}
export async function metaWebhook(req, env, url) {
  const hook = (url.pathname.match(/^\/api\/meta\/webhook\/([a-f0-9]{32})$/) || [])[1];
  if (!hook) return fail('Não encontrado.', 404);
  let a = null;
  try { a = await env.DB.prepare('SELECT id,wa_mode,cloud_phone_id,cloud_token,cloud_secret,cloud_verify FROM accounts WHERE cloud_hook=? AND active=1').bind(hook).first(); } catch {}
  if (!a) return fail('Não encontrado.', 404);
  if (req.method === 'GET') {
    const ok = url.searchParams.get('hub.mode') === 'subscribe' && url.searchParams.get('hub.verify_token') === a.cloud_verify;
    return new Response(ok ? url.searchParams.get('hub.challenge') || '' : 'token errado', { status: ok ? 200 : 403 });
  }
  if (req.method !== 'POST') return fail('Método não permitido.', 405);
  const raw = await req.text();
  if (!await verifySignature(env, a, req, raw)) return fail('Assinatura inválida.', 401);
  let body = {};
  try { body = JSON.parse(raw); } catch {}
  for (const entry of body.entry || []) for (const ch of entry.changes || []) {
    const v = ch.value || {};
    if (v.metadata?.phone_number_id && a.cloud_phone_id && String(v.metadata.phone_number_id) !== String(a.cloud_phone_id)) continue;
    const names = Object.fromEntries((v.contacts || []).map(c => [c.wa_id, c.profile?.name || '']));
    const list = [], medias = [];
    for (const msg of v.messages || []) {
      const b = textOf(msg);
      if (!b) continue;
      list.push({ wa_id: msg.id, phone: msg.from, jid: msg.from + '@s.whatsapp.net', name: names[msg.from] || '', body: b, ts: Number(msg.timestamp) || undefined });
      const md = msg[msg.type];
      if (md?.id && ['image', 'video', 'audio', 'document', 'sticker'].includes(msg.type)) medias.push({ wa_id: msg.id, id: md.id, mime: md.mime_type, name: md.filename || '' });
      if (msg.type === 'contacts' && msg.contacts?.[0]) {
        const c = msg.contacts[0], ph = c.phones?.[0];
        const vc = `BEGIN:VCARD\nVERSION:3.0\nFN:${c.name?.formatted_name || ''}\nTEL;type=CELL;waid=${ph?.wa_id || ''}:${ph?.phone || ''}\nEND:VCARD`;
        medias.push({ wa_id: msg.id, vcard: vc, mime: 'text/vcard', name: c.name?.formatted_name || '' });
      }
    }
    if (list.length) { await saveInbound(env, a.id, list); try { await cloudFlush(env, a.id); } catch {} }   // respostas do robô saem na hora
    for (const md of medias) {
      try {
        let data;
        if (md.vcard) data = toBase64(enc.encode(md.vcard));
        else {
          const meta = await graph(env, a, `/${md.id}`);
          if (Number(meta.file_size) > 1_900_000) continue;
          const token = await unseal(env, a.cloud_token);
          const f = await fetch(meta.url, { headers: { Authorization: 'Bearer ' + token } });
          if (!f.ok) continue;
          data = toBase64(new Uint8Array(await f.arrayBuffer()));
          md.mime = (md.mime || meta.mime_type || 'application/octet-stream').split(';')[0];
        }
        const msg = await env.DB.prepare('SELECT m.id FROM messages m JOIN leads l ON l.id=m.lead_id WHERE l.account_id=? AND m.wa_id=? LIMIT 1').bind(a.id, md.wa_id).first();
        if (!msg) continue;
        const id = await saveMedia(env, a.id, { mime: md.mime, name: md.name, data });
        await env.DB.prepare('UPDATE messages SET media_id=? WHERE id=?').bind(id, msg.id).run();
      } catch (e) { console.error('meta media', e?.message); }
    }
    // Tracinhos: sent → delivered → read (só sobe); failed com o motivo
    const order = { sent: 1, delivered: 2, read: 3 };
    for (const st of v.statuses || []) {
      if (st.status === 'failed') {
        await env.DB.prepare(`UPDATE messages SET status='failed', error=? WHERE wa_id=? AND direction='out' AND lead_id IN (SELECT id FROM leads WHERE account_id=?)`)
          .bind(clean(friendly(st.errors?.[0]), 300), st.id, a.id).run();
        continue;
      }
      if (!order[st.status]) continue;
      const lower = Object.keys(order).filter(k => order[k] < order[st.status]).concat(['pending', 'sending']);
      await env.DB.prepare(`UPDATE messages SET status=? WHERE wa_id=? AND direction='out' AND status IN (${lower.map(() => '?').join(',')})
        AND lead_id IN (SELECT id FROM leads WHERE account_id=?)`).bind(st.status, st.id, ...lower, a.id).run();
    }
  }
  return json({ ok: true });
}
export { leadByPhone };
