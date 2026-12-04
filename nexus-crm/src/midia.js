/* Fotos, áudios, vídeos e arquivos nas conversas (04/12/2026).
   O arquivo fica no banco (tabela media) e some depois de MEDIA_DAYS dias para não encher o banco.
   A ponte manda o arquivo que chegou (/api/bridge/media) e busca o que sai do CRM (/api/bridge/media/:id). */
export const MAX_MEDIA = 1_900_000;   // ~1,9 MB por arquivo (limite de uma linha do banco)
export const MEDIA_DAYS = 60;

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const fail = (message, status = 400) => json({ error: message }, status);
const clean = (v, n = 255) => String(v ?? '').trim().slice(0, n);

export function kindOf(mime) {
  const m = String(mime || '').toLowerCase();
  if (m.startsWith('text/vcard') || m.startsWith('text/x-vcard')) return 'contact';
  if (m === 'application/x-wa-poll') return 'poll';
  if (m.startsWith('image/')) return 'image';
  if (m.startsWith('video/')) return 'video';
  if (m.startsWith('audio/')) return 'audio';
  return 'document';
}
export function labelOf(kind, name = '') {
  if (kind === 'contact') return '👤 Contato' + (name ? ': ' + name : '');
  if (kind === 'poll') return '📊 Enquete' + (name ? ': ' + name : '');
  return { image: '📷 Foto', video: '🎬 Vídeo', audio: '🎤 Áudio' }[kind] || ('📄 Documento' + (name ? ': ' + name : ''));
}
export function fromBase64(b64) {
  const s = atob(String(b64 || '').replace(/^data:[^,]*,/, ''));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
export function toBase64(bytes) {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}
const safeMime = v => /^[a-z]+\/[a-z0-9.+-]+(;\s*codecs=[a-z0-9.,+-]+)?$/i.test(String(v || '')) ? String(v).toLowerCase() : 'application/octet-stream';

/* Guarda o arquivo e devolve o id. Lança erro com texto para o usuário. */
export async function saveMedia(env, acc, { mime, name, data }) {
  let bytes;
  try { bytes = fromBase64(data); } catch { throw Error('Arquivo inválido.'); }
  if (!bytes.length) throw Error('Arquivo vazio.');
  if (bytes.length > MAX_MEDIA) throw Error('Arquivo grande demais (máximo 1,9 MB).');
  const r = await env.DB.prepare('INSERT INTO media(account_id,mime,name,size,data,created_at) VALUES(?,?,?,?,?,?)')
    .bind(acc, safeMime(mime), clean(name, 150), bytes.length, bytes, new Date().toISOString()).run();
  return r.meta.last_row_id;
}
async function mediaRow(env, acc, id) {
  return env.DB.prepare('SELECT id,mime,name,size,data FROM media WHERE id=? AND account_id=?').bind(Number(id), acc).first();
}

/* Rotas da ponte (conta já conferida pela chave da ponte) */
export async function bridgeMedia(req, env, url, acc, input) {
  const p = url.pathname, m = req.method;
  if (p === '/api/bridge/media' && m === 'POST') {
    const x = await input(req);
    const msg = await env.DB.prepare(`SELECT m.id FROM messages m JOIN leads l ON l.id=m.lead_id WHERE l.account_id=? AND m.wa_id=? ORDER BY m.id DESC LIMIT 1`)
      .bind(acc, clean(x.wa_id, 120)).first();
    if (!msg) return fail('Mensagem não encontrada.', 404);
    let id;
    try { id = await saveMedia(env, acc, x); } catch (e) { return fail(e.message, 413); }
    await env.DB.prepare('UPDATE messages SET media_id=? WHERE id=?').bind(id, msg.id).run();
    return json({ ok: true, id });
  }
  const g = p.match(/^\/api\/bridge\/media\/(\d+)$/);
  if (g && m === 'GET') {
    const row = await mediaRow(env, acc, g[1]);
    if (!row?.data) return fail('Arquivo não encontrado.', 404);
    return json({ mime: row.mime, name: row.name, kind: kindOf(row.mime), data: toBase64(new Uint8Array(row.data)) });
  }
  return null;
}

/* Painel: abre o arquivo (só da própria conta) */
export async function panelMedia(req, env, url, acc) {
  const g = url.pathname.match(/^\/api\/media\/(\d+)$/);
  if (!g || req.method !== 'GET') return null;
  const row = await mediaRow(env, acc, g[1]);
  if (!row?.data) return fail('Este arquivo não está mais disponível.', 404);
  const name = (row.name || 'arquivo').replace(/[^\w.\- ]/g, '_');
  return new Response(new Uint8Array(row.data), { headers: {
    'Content-Type': row.mime, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': (kindOf(row.mime) === 'document' ? 'attachment' : 'inline') + `; filename="${name}"`,
    'Content-Security-Policy': "default-src 'none'; img-src 'self'; media-src 'self'; sandbox",
  } });
}

/* Limpeza diária: arquivos com mais de MEDIA_DAYS dias */
export async function cleanOldMedia(env) {
  const limit = new Date(Date.now() - MEDIA_DAYS * 86400_000).toISOString();
  // fotos do Catálogo nunca são apagadas
  await env.DB.prepare('DELETE FROM media WHERE created_at < ? AND id NOT IN (SELECT media_id FROM products WHERE media_id IS NOT NULL)').bind(limit).run();
}
