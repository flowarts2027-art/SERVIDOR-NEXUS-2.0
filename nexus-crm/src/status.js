/* Status do WhatsApp e galeria de mídia (04/12/2026).
   - Status dos contatos: a ponte manda o que chega em "status@broadcast"; some depois de 24 horas.
   - Meu status: texto com cor de fundo, foto ou vídeo; a ponte publica para os contatos do CRM.
   - Galeria (Mídia): fotos, vídeos, documentos e áudios de todas as conversas da conta.
   Status só existe no QR Code: a API oficial da Meta não publica nem lê status. */
import { saveMedia, kindOf } from './midia.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const fail = (message, status = 400) => json({ error: message }, status);
const clean = (v, n = 255) => String(v ?? '').trim().slice(0, n);
const DAY = 24 * 3600_000;
export const STATUS_COLORS = ['#25d366', '#1663e0', '#7f66ff', '#ff2e74', '#fa6533', '#111b21', '#009de2', '#c0392b'];

/* ---------- Ponte ---------- */
export async function bridgeStatus(req, env, url, acc, input) {
  const p = url.pathname, m = req.method;
  if (p === '/api/bridge/status-posts' && m === 'POST') {
    const x = await input(req);
    let saved = 0;
    for (const it of (Array.isArray(x.items) ? x.items : []).slice(0, 100)) {
      const wa = clean(it.wa_id, 120), phone = String(it.phone || '').replace(/\D/g, '');
      if (!wa || !phone) continue;
      const when = it.ts ? new Date(Number(it.ts) * 1000).toISOString() : new Date().toISOString();
      if (Date.now() - Date.parse(when) > DAY) continue;
      const r = await env.DB.prepare('INSERT OR IGNORE INTO statuses(account_id,mine,wa_id,phone,name,body,kind,created_at) VALUES(?,0,?,?,?,?,?,?)')
        .bind(acc, wa, phone, clean(it.name, 150), clean(it.body, 2000), clean(it.kind, 20) || 'text', when).run();
      saved += r.meta.changes || 0;
    }
    return json({ ok: true, saved });
  }
  if (p === '/api/bridge/status-media' && m === 'POST') {
    const x = await input(req);
    const s = await env.DB.prepare('SELECT id FROM statuses WHERE account_id=? AND wa_id=?').bind(acc, clean(x.wa_id, 120)).first();
    if (!s) return fail('Status não encontrado.', 404);
    let id; try { id = await saveMedia(env, acc, x); } catch (e) { return fail(e.message, 413); }
    await env.DB.prepare('UPDATE statuses SET media_id=? WHERE id=?').bind(id, s.id).run();
    return json({ ok: true });
  }
  if (p === '/api/bridge/status-out' && m === 'GET') {
    const rows = (await env.DB.prepare(`SELECT s.id,s.body,s.bg,s.media_id,md.mime AS media_mime FROM statuses s LEFT JOIN media md ON md.id=s.media_id
      WHERE s.account_id=? AND s.mine=1 AND s.state='pending' ORDER BY s.id LIMIT 3`).bind(acc).all()).results;
    if (!rows.length) return json({ posts: [], recipients: [] });
    for (const r of rows) { r.media_kind = r.media_id ? kindOf(r.media_mime) : ''; await env.DB.prepare("UPDATE statuses SET state='sending' WHERE id=?").bind(r.id).run(); }
    const rec = (await env.DB.prepare(`SELECT phone FROM leads WHERE account_id=? AND phone GLOB '55[0-9]*' AND length(phone) BETWEEN 12 AND 13
      AND jid NOT LIKE '%@g.us' ORDER BY COALESCE(last_at,created_at) DESC LIMIT 1500`).bind(acc).all()).results.map(r => r.phone + '@s.whatsapp.net');
    return json({ posts: rows, recipients: rec });
  }
  const done = p.match(/^\/api\/bridge\/status-out\/(\d+)$/);
  if (done && m === 'POST') {
    const x = await input(req);
    await env.DB.prepare('UPDATE statuses SET state=?, wa_id=COALESCE(?,wa_id) WHERE id=? AND account_id=? AND mine=1')
      .bind(x.ok ? 'sent' : 'failed', x.wa_id ? clean(x.wa_id, 120) : null, Number(done[1]), acc).run();
    return json({ ok: true });
  }
  return null;
}

/* ---------- Painel ---------- */
export async function panelStatus(req, env, url, acc, input) {
  const p = url.pathname, m = req.method;
  if (p === '/api/status' && m === 'GET') {
    const since = new Date(Date.now() - DAY).toISOString();
    const r = (await env.DB.prepare(`SELECT s.id,s.mine,s.phone,s.name,s.body,s.kind,s.bg,s.media_id,s.state,s.created_at,md.mime AS media_mime,
      l.id AS lead_id, l.name AS lead_name, l.avatar FROM statuses s LEFT JOIN media md ON md.id=s.media_id
      LEFT JOIN leads l ON l.account_id=s.account_id AND l.phone=s.phone
      WHERE s.account_id=? AND s.created_at>=? ORDER BY s.created_at`).bind(acc, since).all()).results;
    for (const x of r) x.media_kind = x.media_id && x.media_mime ? kindOf(x.media_mime) : '';
    const a = await env.DB.prepare("SELECT COALESCE(wa_mode,'qr') AS mode FROM accounts WHERE id=?").bind(acc).first().catch(() => null);
    return json({ mine: r.filter(x => x.mine), others: r.filter(x => !x.mine), colors: STATUS_COLORS, cloud: a?.mode === 'cloud' });
  }
  if (p === '/api/status' && m === 'POST') {
    const a = await env.DB.prepare("SELECT COALESCE(wa_mode,'qr') AS mode FROM accounts WHERE id=?").bind(acc).first().catch(() => null);
    if (a?.mode === 'cloud') return fail('Status só funciona com o WhatsApp conectado pelo QR Code. A API oficial da Meta não publica status.');
    const x = await input(req);
    const text = clean(x.text, 700), bg = STATUS_COLORS.includes(x.bg) ? x.bg : STATUS_COLORS[0];
    let media = null;
    if (x.media?.data) { try { media = await saveMedia(env, acc, x.media); } catch (e) { return fail(e.message, 413); } }
    if (!text && !media) return fail('Escreva um texto ou escolha uma foto ou vídeo.');
    const kind = media ? kindOf(x.media.mime) : 'text';
    if (media && !['image', 'video'].includes(kind)) return fail('No status, só foto, vídeo ou texto.');
    await env.DB.prepare("INSERT INTO statuses(account_id,mine,wa_id,phone,name,body,kind,bg,media_id,state,created_at) VALUES(?,1,?,'','Meu status',?,?,?,?,'pending',?)")
      .bind(acc, 'meu-' + crypto.randomUUID(), text, kind, bg, media, new Date().toISOString()).run();
    return json({ ok: true }, 201);
  }
  if (p === '/api/media-list' && m === 'GET') {
    const kind = url.searchParams.get('kind') || 'image';
    const like = { image: 'image/%', video: 'video/%', audio: 'audio/%' }[kind];
    const before = Number(url.searchParams.get('before')) || 1e15;
    const sql = `SELECT md.id AS media_id, md.mime, md.name, md.size, m.created_at, m.direction, l.id AS lead_id, l.name AS lead_name, l.phone
      FROM messages m JOIN leads l ON l.id=m.lead_id JOIN media md ON md.id=m.media_id
      WHERE l.account_id=? AND md.id < ? AND ${like ? 'md.mime LIKE ?' : "md.mime NOT LIKE 'image/%' AND md.mime NOT LIKE 'video/%' AND md.mime NOT LIKE 'audio/%' AND md.mime NOT LIKE 'text/vcard%' AND md.mime <> 'application/x-wa-poll'"}
      ORDER BY md.id DESC LIMIT 60`;
    const r = like ? await env.DB.prepare(sql).bind(acc, before, like).all() : await env.DB.prepare(sql).bind(acc, before).all();
    return json({ items: r.results });
  }
  return null;
}

/* Limpeza: status com mais de 24 horas (e o arquivo dele) */
export async function cleanStatuses(env) {
  const limit = new Date(Date.now() - DAY).toISOString();
  await env.DB.prepare('DELETE FROM media WHERE id IN (SELECT media_id FROM statuses WHERE created_at < ? AND media_id IS NOT NULL)').bind(limit).run();
  await env.DB.prepare('DELETE FROM statuses WHERE created_at < ?').bind(limit).run();
}
