/* Catálogo de produtos/serviços (04/12/2026), como o "Catálogo" do WhatsApp Business.
   Cada item tem nome, preço, descrição e foto. Pelo clipe da conversa, o item vai como foto com legenda. */
import { saveMedia } from './midia.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const fail = (message, status = 400) => json({ error: message }, status);
const clean = (v, n = 255) => String(v ?? '').trim().slice(0, n);
export const brl = c => (Number(c || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function productText(p) {
  return [`*${p.name}*`, p.price ? brl(p.price) : '', p.description || ''].filter(Boolean).join('\n');
}

export async function catalogApi(req, env, url, acc, input) {
  const p = url.pathname, m = req.method;
  if (!p.startsWith('/api/catalogo')) return null;
  if (p === '/api/catalogo' && m === 'GET') {
    const r = await env.DB.prepare('SELECT id,name,price,description,media_id,active FROM products WHERE account_id=? ORDER BY active DESC, name COLLATE NOCASE').bind(acc).all();
    return json({ products: r.results });
  }
  const one = p.match(/^\/api\/catalogo(?:\/(\d+))?$/);
  if (!one) return fail('Rota não encontrada.', 404);
  const cur = one[1] ? await env.DB.prepare('SELECT * FROM products WHERE id=? AND account_id=?').bind(Number(one[1]), acc).first() : null;
  if (one[1] && !cur) return fail('Item não encontrado.', 404);
  if (m === 'DELETE' && cur) { await env.DB.prepare('DELETE FROM products WHERE id=?').bind(cur.id).run(); return json({ ok: true }); }
  if ((m === 'POST' && !cur) || (m === 'PUT' && cur)) {
    const x = await input(req);
    const name = clean(x.name, 120), price = Math.max(0, Math.round(Number(x.price) || 0)), description = clean(x.description, 1000);
    if (!name) return fail('Escreva o nome do item.');
    let media = cur?.media_id || null;
    if (x.photo) { try { media = await saveMedia(env, acc, { mime: x.photo_mime || 'image/jpeg', name: 'catalogo.jpg', data: x.photo }); } catch (e) { return fail(e.message, 413); } }
    if (x.remove_photo) media = null;
    const active = x.active === undefined ? 1 : (x.active ? 1 : 0);
    if (cur) await env.DB.prepare('UPDATE products SET name=?,price=?,description=?,media_id=?,active=? WHERE id=?').bind(name, price, description, media, active, cur.id).run();
    else await env.DB.prepare('INSERT INTO products(account_id,name,price,description,media_id,active,created_at) VALUES(?,?,?,?,?,?,?)').bind(acc, name, price, description, media, active, new Date().toISOString()).run();
    return json({ ok: true }, cur ? 200 : 201);
  }
  return fail('Rota não encontrada.', 404);
}
