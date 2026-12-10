// Editor de Reels (Rodrigo, 10/12/2026): modelos prontos do HyperFrames, campos em português,
// vídeo montado de graça no GitHub (workflow reels-editor-render.yml) e devolvido ao Nexus.
// Não publica nada: o vídeo fica para baixar no Master.
import { REELS_MODELOS } from "./reels-catalog.js";

const NS = "reels-editor";
const MAX_JOBS = 60;
const MAX_IMG = 8 * 1024 * 1024;
const IMG_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const CALLBACK_PATH = "/api/internal/reels-editor/upload";
const STALE_MS = 30 * 60 * 1000;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8" } });

function publicBase(env) {
  return String(env.PUBLIC_BASE_URL || "").replace(/\/+$/, "");
}

export function modeloPorId(id) {
  return REELS_MODELOS.find(m => m.id === String(id || "")) || null;
}

// Monta os textos que vão ao renderizador. Texto vazio usa o padrão em português.
// Imagem: só aceita foto que já está no Nexus (/media/posts/reels-editor/img/...).
export function montarCampos(modelo, entrada, base) {
  const campos = {};
  const prefixo = base + "/media/posts/reels-editor/img/";
  for (const c of modelo.campos) {
    const bruto = entrada && typeof entrada[c.id] === "string" ? entrada[c.id].trim() : "";
    if (c.tipo === "texto") {
      const valor = (bruto || c.padrao || "").replace(/[\u0000-\u001f]/g, " ").slice(0, c.max || 120);
      campos[c.id] = valor;
    } else if (bruto) {
      if (!base || !bruto.startsWith(prefixo) || bruto.includes("..")) throw new Error("imagem_invalida:" + c.id);
      campos[c.id] = bruto;
    } else if (c.padrao === "") {
      campos[c.id] = ""; // esconde (ex.: logo opcional)
    } // padrao null: fica a imagem que vem no modelo
  }
  return campos;
}

async function lerJobs(env) {
  const row = await env.DB.prepare(
    "SELECT value_json FROM nexus_state WHERE namespace=?1 AND item_key='jobs' AND client_id='' LIMIT 1"
  ).bind(NS).first().catch(() => null);
  try { const v = JSON.parse(String(row?.value_json || "{}")); return Array.isArray(v.jobs) ? v.jobs : []; } catch { return []; }
}

async function gravarJobs(env, jobs) {
  await env.DB.prepare(
    `INSERT INTO nexus_state(namespace, item_key, client_id, value_json, updated_at)
     VALUES(?1, 'jobs', '', ?2, CURRENT_TIMESTAMP)
     ON CONFLICT(namespace, item_key, client_id) DO UPDATE SET value_json=excluded.value_json, updated_at=CURRENT_TIMESTAMP`
  ).bind(NS, JSON.stringify({ jobs: jobs.slice(-MAX_JOBS) })).run();
}

// Visão para a tela: sem o token de retorno; pedido parado há 30 min vira erro.
export function jobsView(jobs, now = Date.now()) {
  return jobs.slice().reverse().map(j => {
    const parado = j.status === "gerando" && now - Date.parse(j.criadoEm || 0) > STALE_MS;
    return {
      id: j.id, modelo: j.modelo, titulo: j.titulo, criadoEm: j.criadoEm,
      status: parado ? "erro" : j.status,
      erro: parado ? "O GitHub não devolveu o vídeo em 30 minutos." : (j.erro || ""),
      videoUrl: j.videoUrl || ""
    };
  });
}

async function salvarImagem(request, env) {
  if (!env.MEDIA) return json({ error: "r2_unavailable" }, 503);
  const form = await request.formData().catch(() => null);
  const file = form?.get("imagem");
  if (!file || typeof file === "string") return json({ error: "imagem_obrigatoria", message: "Escolha uma imagem." }, 400);
  const ext = IMG_TYPES[file.type];
  if (!ext) return json({ error: "tipo_invalido", message: "Use JPG, PNG ou WEBP." }, 400);
  if (file.size > MAX_IMG) return json({ error: "imagem_grande", message: "Imagem maior que 8 MB." }, 400);
  const key = "posts/reels-editor/img/" + crypto.randomUUID() + "." + ext;
  await env.MEDIA.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type, cacheControl: "public, max-age=31536000, immutable" } });
  return json({ ok: true, url: publicBase(env) + "/media/" + key }, 201);
}

async function gerar(request, env) {
  const body = await request.json().catch(() => ({}));
  const modelo = modeloPorId(body?.modelo);
  if (!modelo) return json({ error: "modelo_invalido", message: "Escolha um modelo." }, 400);
  const base = publicBase(env);
  if (!base) return json({ error: "public_base_url_missing" }, 500);
  let campos;
  try { campos = montarCampos(modelo, body?.campos || {}, base); }
  catch (e) { return json({ error: "imagem_invalida", message: "Suba a imagem pelo editor." }, 400); }
  const ghToken = String(env.GITHUB_ACTIONS_TOKEN || env.GITHUB_TOKEN || "").trim();
  if (!ghToken) return json({ error: "github_token_missing", message: "O Nexus está sem a chave do GitHub." }, 500);

  const id = new Date().toISOString().slice(0, 10).replace(/-/g, "") + "-" + crypto.randomUUID().slice(0, 8);
  const token = crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");
  const jobs = await lerJobs(env);
  jobs.push({ id, modelo: modelo.id, titulo: modelo.titulo, criadoEm: new Date().toISOString(), status: "gerando", token });
  await gravarJobs(env, jobs);

  const [owner, name] = String(env.GITHUB_INGEST_REPOSITORY || "flowarts2027-art/SERVIDOR-NEXUS-2.0").trim().split("/");
  let resp;
  try {
    resp = await fetch(`https://api.github.com/repos/${owner}/${name}/dispatches`, {
      method: "POST",
      headers: { authorization: `Bearer ${ghToken}`, accept: "application/vnd.github+json", "content-type": "application/json", "user-agent": "NEXUS-Reels-Editor" },
      body: JSON.stringify({ event_type: "reels-editor-render", client_payload: {
        job_id: id, modelo: modelo.id, campos: JSON.stringify(campos),
        callback_url: base + CALLBACK_PATH, callback_token: token } }),
      signal: AbortSignal.timeout(15000)
    });
  } catch { resp = null; }
  if (!resp || resp.status !== 204) {
    const detalhe = resp ? (await resp.text().catch(() => "")).slice(0, 160) : "sem resposta";
    await marcar(env, id, { status: "erro", erro: "O GitHub não aceitou o pedido (" + (resp?.status || "rede") + ")." });
    console.error("reels_editor_dispatch_failed", { status: resp?.status, detalhe });
    return json({ error: "dispatch_failed", message: "O GitHub não aceitou o pedido. Tente de novo." }, 502);
  }
  return json({ ok: true, id, status: "gerando" }, 202);
}

async function marcar(env, id, patch) {
  const jobs = await lerJobs(env);
  const j = jobs.find(x => x.id === id);
  if (!j) return null;
  Object.assign(j, patch);
  await gravarJobs(env, jobs);
  return j;
}

// Rotas do Master (a sessão já foi conferida em index.js).
export async function handleReelsEditorMaster(request, env, url) {
  if (!url.pathname.startsWith("/api/master/reels-editor")) return null;
  const rota = url.pathname.slice("/api/master/reels-editor".length);
  if (rota === "/modelos" && request.method === "GET") return json({ ok: true, modelos: REELS_MODELOS });
  if (rota === "/imagem" && request.method === "POST") return salvarImagem(request, env);
  if (rota === "/gerar" && request.method === "POST") return gerar(request, env);
  if (rota === "/videos" && request.method === "GET") return json({ ok: true, videos: jobsView(await lerJobs(env)) });
  return json({ error: "not_found" }, 404);
}

// Retorno do GitHub: PUT com o MP4 (ou cabeçalho x-nexus-falha quando o render falhou).
export async function handleReelsEditorCallback(request, env, url) {
  if (url.pathname !== CALLBACK_PATH) return null;
  if (request.method !== "PUT") return json({ error: "method_not_allowed" }, 405);
  const id = String(request.headers.get("x-nexus-job-id") || "").trim();
  const token = String(request.headers.get("x-nexus-callback-token") || "").trim();
  const jobs = await lerJobs(env);
  const job = jobs.find(j => j.id === id);
  if (!id || !token || !job || !job.token || job.token !== token) return json({ error: "unauthorized" }, 401);
  if (request.headers.get("x-nexus-falha")) {
    Object.assign(job, { status: "erro", erro: "O render falhou no GitHub.", token: "" });
    await gravarJobs(env, jobs);
    return json({ ok: true });
  }
  if (!env.MEDIA || !request.body) return json({ error: "r2_unavailable" }, 503);
  const tamanho = Number(request.headers.get("content-length") || 0);
  if (!tamanho || tamanho > 60 * 1024 * 1024) return json({ error: "invalid_video_size" }, 400);
  const key = "posts/reels-editor/videos/" + id + ".mp4";
  await env.MEDIA.put(key, request.body, { httpMetadata: { contentType: "video/mp4", cacheControl: "public, max-age=31536000, immutable" } });
  Object.assign(job, { status: "pronto", videoUrl: publicBase(env) + "/media/" + key, prontoEm: new Date().toISOString(), token: "" });
  await gravarJobs(env, jobs);
  return json({ ok: true, videoUrl: job.videoUrl }, 201);
}
