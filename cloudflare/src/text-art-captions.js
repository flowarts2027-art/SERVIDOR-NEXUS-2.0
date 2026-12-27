// Refazer as legendas de artes que já chegaram com texto (Rodrigo, 02/12/2026, Adimax).
// Para cada post do cliente que ainda não saiu, no período pedido: lê o nome do produto escrito na arte,
// acha no catálogo e troca a legenda pela legenda DESSE produto, na estação do dia em que o post sai.
// Story não tem legenda. Post publicado ou saindo não muda. Não mexe na imagem nem na aprovação.

import { PHOTO_CAMPAIGNS } from "./client-photo-plans.js";
import { visionText } from "./art-frame.js";
import { readArtProduct, productCaption } from "./packshot.js";
import { withOrderCode } from "./caption-templates.js";

function mediaKey(url) {
  const at = String(url || "").indexOf("/media/");
  return at >= 0 ? decodeURIComponent(String(url).slice(at + 7).split("?")[0]) : "";
}

export async function recaptionTextArts(env, client, { from, to, dryRun = false } = {}, deps = {}) {
  const clientId = String(client?.id || "");
  const marca = PHOTO_CAMPAIGNS[clientId]?.marca || "";
  if (!marca) throw new Error("client_without_catalog");
  const read = deps.read || (bytes => readArtProduct(env, { marca, bytes, askVision: (b, q) => visionText(env, b, q, { maxTokens: 60, width: 1024 }) }));
  const rows = await env.DB.prepare(
    `SELECT id, scheduled_for, caption, payload_json FROM post_ledger
     WHERE client_id=?1 AND scheduled_for>=?2 AND scheduled_for<?3
     AND COALESCE(media_id,'')='' AND COALESCE(status,'') NOT IN ('published','publishing') AND COALESCE(status,'') NOT LIKE 'cancel%'
     AND COALESCE(json_extract(payload_json,'$.creativeFeatures.requestedFormat'),'post')<>'story'
     ORDER BY scheduled_for ASC LIMIT 120`
  ).bind(clientId, String(from), String(to)).all();
  const out = [];
  for (const row of rows?.results || []) {
    let payload = {};
    try { payload = JSON.parse(row.payload_json || "{}"); } catch { payload = {}; }
    const key = mediaKey(payload.imageUrl);
    const obj = key ? await env.MEDIA.get(key) : null;
    if (!obj) { out.push({ postId: row.id, ok: false, error: "imagem_sumiu" }); continue; }
    const result = await read(new Uint8Array(await obj.arrayBuffer())).catch(() => ({ lido: "", produto: null }));
    const caption = withOrderCode(client, productCaption(marca, result.produto, new Date(row.scheduled_for)));
    if (!caption.trim()) { out.push({ postId: row.id, ok: false, lido: result.lido, error: "sem_legenda" }); continue; }
    if (!dryRun) {
      await env.DB.prepare(
        "UPDATE post_ledger SET caption=?1, updated_at=CURRENT_TIMESTAMP WHERE id=?2 AND client_id=?3 AND COALESCE(media_id,'')='' AND COALESCE(status,'') NOT IN ('published','publishing')"
      ).bind(caption, row.id, clientId).run();
    }
    out.push({ postId: row.id, when: row.scheduled_for, ok: true, lido: result.lido, produto: result.produto?.nome || "", caption });
  }
  return { ok: true, clientId, changed: dryRun ? 0 : out.filter(r => r.ok).length, posts: out };
}
