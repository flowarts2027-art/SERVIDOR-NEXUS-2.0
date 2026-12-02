// Repetição das artes já publicadas (Rodrigo, 27/11/2026): a GILTEC da Sheila não ganha imagem nova.
// O Nexus repete, todo dia, um post e um story que ela já publicou, começando pelos que saíram há mais tempo.
// A arte é a mesma (já aprovada e já com a logo): só é copiada para o post novo, sem moldura e sem logo de novo.
// A legenda muda, porque o Publisher barra legenda repetida (e a da arte original já saiu).
// Das 21h às 23h faz o dia seguinte; das 6h às 8h completa o dia de hoje se faltou alguma peça.

import { getClient } from "./clients.js";
import { isClientPaused } from "./client-pause.js";
import { BLOCKED_PUBLISH_CLIENTS } from "./publisher.js";
import { nextCaption } from "./master-upload.js";
import { withOrderCode } from "./caption-templates.js";
import { brasiliaToIso } from "./manual-reel.js";

// Sabor do Campo (Rodrigo, 30/11/2026): sem foto nova; repete as artes já publicadas.
// Sheila (giltec-locacoes) saiu da repetição em 02/12/2026, a pedido do Rodrigo: ela ganhou a campanha de Natal.
export const REPEAT_ART_CLIENTS = Object.freeze(["sabor-do-campo"]);
export const MIN_GAP_DAYS = 5; // a mesma arte não volta antes de 5 dias
const DAY_MS = 86400000;
const OPEN = new Set(["ready", "scheduled", "publishing", "published"]);

function parse(text) {
  try { const v = JSON.parse(text || "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; }
}

// Dia e hora de Brasília (sem horário de verão).
export function localDay(iso) {
  const ms = Date.parse(String(iso || ""));
  return Number.isFinite(ms) ? new Date(ms - 3 * 3600000).toISOString().slice(0, 10) : "";
}
export function localTime(iso) {
  const ms = Date.parse(String(iso || ""));
  return Number.isFinite(ms) ? new Date(ms - 3 * 3600000).toISOString().slice(11, 16) : "";
}

// Só post de uma imagem e story de imagem (carrossel, Reels e story em vídeo ficam de fora).
export function artFormat(row = {}) {
  const p = row.payload || {};
  if (p.formatBuild?.videoUrl || p.videoUrl) return "";
  const f = String(p.creativeFeatures?.requestedFormat || p.intelligence?.format || "").toLowerCase();
  if (f === "story" || String(row.id || "").startsWith("upload-story-")) return "story";
  if (f === "post" || f === "feed" || String(row.id || "").startsWith("upload-feed-")) return "post";
  return "";
}

const rootOf = row => String(row.payload?.repeatOf || row.id || "");

// Escolhe a arte para repetir: a que saiu (original ou repetida) há mais tempo, e nunca antes de MIN_GAP_DAYS.
export function pickSource(rows = [], format, date) {
  const target = Date.parse(date + "T12:00:00Z");
  const lastUse = new Map();
  for (const row of rows) {
    if (!OPEN.has(row.status) || artFormat(row) !== format) continue;
    const day = localDay(row.scheduled_for || row.payload?.publishedAt);
    if (!day) continue;
    const root = rootOf(row);
    if (!lastUse.has(root) || lastUse.get(root) < day) lastUse.set(root, day);
  }
  const originals = rows.filter(row => row.status === "published" && artFormat(row) === format
    && !row.payload?.repeatOf && String(row.payload?.imageUrl || "").includes("/media/"));
  const ok = originals
    .map(row => ({ row, last: lastUse.get(row.id) || "0000-00-00" }))
    .filter(item => (target - Date.parse(item.last + "T12:00:00Z")) / DAY_MS >= MIN_GAP_DAYS)
    .sort((a, b) => a.last.localeCompare(b.last) || String(a.row.scheduled_for || "").localeCompare(String(b.row.scheduled_for || "")) || a.row.id.localeCompare(b.row.id));
  return ok[0]?.row || null;
}

// O dia já tem peça desse formato? (pendente, aprovada ou publicada; falha ou recusada não conta)
export function dayHas(rows = [], format, date) {
  return rows.some(row => OPEN.has(row.status) && row.approval_status !== "rejected"
    && artFormat(row) === format && localDay(row.scheduled_for) === date);
}

// Mesma conta do Publisher (agent-runtime): palavras de 3+ letras em comum.
function words(text) {
  return new Set(String(text || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/https?:\/\/\S+/g, " ").replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(t => t.length >= 3));
}
export function similarity(a, b) {
  const l = words(a), r = words(b);
  if (!l.size || !r.size) return 0;
  let both = 0;
  for (const t of l) if (r.has(t)) both++;
  return both / new Set([...l, ...r]).size;
}
// O Publisher barra post pronto com legenda 99% igual a uma já publicada.
export function captionRepeats(caption, publishedCaptions = []) {
  return Boolean(String(caption || "").trim()) && publishedCaptions.some(prev => similarity(prev, caption) >= 0.99);
}

async function clientRows(env, clientId) {
  const res = await env.DB.prepare(
    "SELECT id, client_id, scheduled_for, status, approval_status, caption, payload_json FROM post_ledger WHERE client_id=?1 ORDER BY COALESCE(scheduled_for, created_at) DESC LIMIT 400"
  ).bind(clientId).all();
  return (res?.results || []).map(row => ({ ...row, payload: parse(row.payload_json) }));
}

async function freshCaption(env, client, published) {
  for (let tries = 0; tries < 6; tries++) {
    const caption = withOrderCode(client, await nextCaption(env, client, "post"));
    if (!captionRepeats(caption, published)) return caption;
  }
  return "";
}

async function repeatOne(env, client, source, format, date, origin, now, caption) {
  const time = localTime(source.scheduled_for) || (format === "story" ? "17:37" : "09:32");
  const scheduledFor = brasiliaToIso(date, time);
  if (!scheduledFor || Date.parse(scheduledFor) < now.getTime() + 10 * 60000) return { format, skipped: "horario_passou" };
  const oldKey = String(source.payload.imageUrl).split("/media/")[1].replace(/[?#].*$/, "");
  const obj = await env.MEDIA.get(oldKey);
  if (!obj) return { format, skipped: "imagem_sumiu", source: source.id };
  const type = format === "story" ? "story" : "feed";
  const id = "upload-" + type + "-" + crypto.randomUUID();
  const key = "posts/" + client.id + "/" + id + "/" + (format === "story" ? "story.jpg" : "imagem.jpg");
  await env.MEDIA.put(key, await obj.arrayBuffer(), {
    httpMetadata: { contentType: "image/jpeg", cacheControl: "public, max-age=31536000, immutable" },
    customMetadata: { clientId: client.id, postId: id, kind: "repete-arte", repeatOf: source.id }
  });
  const imageUrl = origin + "/media/" + key;
  const title = format === "story" ? "Story" : (caption.split("\n").map(l => l.trim()).find(Boolean) || "Post").slice(0, 160);
  const payload = {
    clientName: client.name || client.id,
    instagram: client.instagram || "",
    imageUrl,
    title,
    creativeFeatures: { requestedFormat: format, hook: title },
    formatBuild: { status: "approved", kind: format, imageUrl, source: "repete-arte", builtAt: now.toISOString(), artChecked: true },
    qualityGates: { copyChief: "approved", designer: "approved", formatBuilder: "approved" },
    visualReview: { media: imageUrl, status: "approved", qualityScore: 100, reviewer: "rodrigo", reason: "Arte já aprovada e publicada, repetida pelo Nexus (regra de 27/11/2026)" },
    intelligence: { format, plannedFormat: format, mediaSource: "repete-arte" },
    dateChoice: "client",
    source: "agente:repete-arte",
    manual: true,
    retryCount: 0,
    brandProfileVersion: source.payload.brandProfileVersion || "",
    createdBy: "agente-repete",
    repeatOf: source.id
  };
  await env.DB.prepare(
    "INSERT INTO post_ledger(id,client_id,scheduled_for,scheduled_hour,status,approval_status,media_id,caption,image_object_key,error,cost_usd,payload_json,created_at,updated_at) VALUES(?1,?2,?3,?4,'ready','approved','',?5,'','',0,?6,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)"
  ).bind(id, client.id, scheduledFor, time, format === "story" ? "" : caption, JSON.stringify(payload)).run();
  return { format, id, repeatOf: source.id, scheduledFor };
}

export async function runRepeatArts(env, at = new Date()) {
  const origin = String(env?.PUBLIC_BASE_URL || "").replace(/\/+$/, "");
  if (!env?.DB || !env?.MEDIA || !origin) return { ran: false, reason: "sem_config" };
  const local = new Date(at.getTime() - 3 * 3600000);
  const hour = local.getUTCHours();
  let date = local.toISOString().slice(0, 10);
  if (hour >= 21) date = new Date(Date.parse(date + "T12:00:00Z") + DAY_MS).toISOString().slice(0, 10);
  else if (hour < 6 || hour >= 8) return { ran: false, reason: "fora_do_horario" };
  const results = [];
  for (const clientId of REPEAT_ART_CLIENTS) {
    if (BLOCKED_PUBLISH_CLIENTS.has(clientId) || isClientPaused(env, clientId)) continue;
    const client = await getClient(env, clientId);
    if (!client || client.status !== "online") continue;
    const rows = await clientRows(env, clientId);
    const published = rows.filter(r => r.status === "published").map(r => String(r.caption || "")).filter(Boolean);
    // Post já agendado com a legenda de um post que já saiu: o Publisher barraria e a cliente ficaria sem post.
    for (const row of rows) {
      if (localDay(row.scheduled_for) !== date || !["ready", "scheduled"].includes(row.status) || artFormat(row) !== "post") continue;
      if (!captionRepeats(row.caption, published)) continue;
      const caption = await freshCaption(env, client, published);
      if (!caption) continue;
      await env.DB.prepare("UPDATE post_ledger SET caption=?2, error='', updated_at=CURRENT_TIMESTAMP WHERE id=?1").bind(row.id, caption).run();
      published.push(caption);
      results.push({ clientId, format: "post", newCaption: row.id });
    }
    for (const format of ["post", "story"]) {
      if (dayHas(rows, format, date)) continue;
      const source = pickSource(rows, format, date);
      if (!source) { results.push({ clientId, format, skipped: "sem_arte_livre" }); continue; }
      const caption = format === "story" ? "" : await freshCaption(env, client, published);
      if (format !== "story" && !caption) { results.push({ clientId, format, skipped: "sem_legenda" }); continue; }
      const r = await repeatOne(env, client, source, format, date, origin, at, caption);
      if (caption) published.push(caption);
      results.push({ clientId, ...r });
    }
  }
  return { ran: true, date, results };
}
