// Editor de Reels (Rodrigo, 10/12/2026): modelos prontos do HyperFrames, campos em português,
// vídeo montado de graça no GitHub (workflow reels-editor-render.yml) e devolvido ao Nexus.
// Não publica nada: o vídeo fica para baixar no Master.
import { REELS_MODELOS } from "./reels-catalog.js";
import { masterUpload, nextCaption } from "./master-upload.js";
import { getClient } from "./clients.js";

const NS = "reels-editor";
const MAX_JOBS = 60;
// Gerador automático sem repetir (Rodrigo, 11/12/2026): o Nexus lembra, por cliente, as rações, as linhas e os
// pets que já viraram vídeo. Só repete uma ração depois que todas as do cliente já foram usadas.
const USADOS_LIMITE = Object.freeze({ produtos: 1500, linhas: 200, pets: 60, cenas: 600 });
// velocidade da voz (1 = normal). O GitHub ajusta a voz pronta com o ffmpeg (vale para todas as vozes).
export const VELOCIDADES_VOZ = Object.freeze(["0.9", "1", "1.1", "1.2"]);
const MAX_IMG = 8 * 1024 * 1024;
const IMG_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const AUDIO_TYPES = { "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/wav": "wav", "audio/x-wav": "wav", "audio/wave": "wav", "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/aac": "aac", "audio/ogg": "ogg" };
const MAX_AUDIO = 15 * 1024 * 1024;

// Músicas próprias (compostas por scripts/video/modelos-hyperframes/musicas/compor.py, sem direito autoral).
export const REELS_MUSICAS = Object.freeze([
  { id: "animada", nome: "Animada" },
  { id: "calma", nome: "Calma" },
  { id: "corporativa", nome: "Corporativa" },
  { id: "urgente", nome: "Urgente" }
]);

// Vozes do Gemini (mesma chave GEMINI_API_KEY da Alice). Algieba foi a aprovada pelo Rodrigo em 25/11/2026.
export const REELS_VOZES = Object.freeze([
  // 11/12/2026 (Rodrigo): a principal é a Algieba ORIGINAL do Gemini. Quando o limite do dia acaba, o editor
  // PARA e avisa; nunca troca a voz sozinho (a Alex saía robotizada sem ele escolher).
  { id: "Algieba", nome: "Masculina Algieba (Gemini, a principal)" },
  { id: "clone:alex", nome: "Masculina Alex (Kaggle, sem limite)" },
  { id: "Charon", nome: "Masculina séria" },
  { id: "Puck", nome: "Masculina animada" },
  { id: "Kore", nome: "Feminina firme" },
  { id: "Aoede", nome: "Feminina leve" },
  { id: "Sulafat", nome: "Feminina calorosa" },
  // Vozes da Microsoft (10/12/2026): sem limite por dia, feitas no GitHub na hora de montar o vídeo.
  // A "Antonio" saiu (10/12/2026: o Rodrigo achou robótica); ficam as Multilingual, mais naturais.
  { id: "ms:pt-BR-MacerioMultilingualNeural", nome: "Masculina Microsoft (sem limite)" },
  { id: "ms:pt-BR-ThalitaMultilingualNeural", nome: "Feminina Microsoft (sem limite)" },
  // A Algieba clonada (Chatterbox) ficou artificial e lenta para o Rodrigo (11/12/2026): só como opção.
  { id: "clone:algieba", nome: "Masculina Algieba clonada (lenta)" }
]);
// vozes feitas no GitHub (não gastam o Gemini): Microsoft ("ms:") e clonada ("clone:")
export const VOZES_MS = Object.freeze(REELS_VOZES.filter(v => /^(ms|clone):/.test(v.id)).map(v => v.id.startsWith("clone:") ? "clone-" + v.id.slice(6) : v.id.slice(3)));
export const MAX_NARRACAO = 1200;

// Narração com voz da Microsoft: o texto vai ao GitHub, que faz a voz antes de montar o vídeo.
// Cada linha da narração é uma cena do vídeo (11/12/2026): as quebras de linha ficam, o resto do espaço é limpo.
export function textoCenas(texto) {
  return String(texto || "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f]/g, " ")
    .split("\n").map(l => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n").slice(0, MAX_NARRACAO).trim();
}
export function narracaoMs(texto, voz) {
  const t = textoCenas(texto);
  const v = String(voz || "").replace(/^ms:/, "").replace(/^clone:/, "clone-");
  if (!t || !VOZES_MS.includes(v)) return { texto: "", voz: "" };
  return { texto: t, voz: v };
}
const JEITOS = Object.freeze({
  normal: "Say in a natural, friendly Brazilian Portuguese voice:",
  animado: "Say in an energetic, upbeat Brazilian Portuguese voice, like a short radio ad:",
  calmo: "Say calmly and warmly, in Brazilian Portuguese:",
  rapido: "Say quickly, like a fast radio ad, in Brazilian Portuguese, with no long pauses:"
});
const TTS_MODELOS = ["gemini-3.1-flash-tts-preview", "gemini-2.5-flash-preview-tts"];

function wavDePcm(pcm, rate = 24000) {
  const h = new DataView(new ArrayBuffer(44));
  const txt = (o, t) => [...t].forEach((c, i) => h.setUint8(o + i, c.charCodeAt(0)));
  txt(0, "RIFF"); h.setUint32(4, 36 + pcm.length, true); txt(8, "WAVE"); txt(12, "fmt ");
  h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true);
  h.setUint32(24, rate, true); h.setUint32(28, rate * 2, true); h.setUint16(32, 2, true); h.setUint16(34, 16, true);
  txt(36, "data"); h.setUint32(40, pcm.length, true);
  const out = new Uint8Array(44 + pcm.length);
  out.set(new Uint8Array(h.buffer), 0); out.set(pcm, 44);
  return out;
}

async function gerarVoz(request, env) {
  const body = await request.json().catch(() => ({}));
  const texto = String(body?.texto || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, MAX_NARRACAO);
  const voz = REELS_VOZES.find(v => v.id === body?.voz && !/^(ms|clone):/.test(v.id))?.id || "Algieba";
  const jeito = JEITOS[body?.jeito] || JEITOS.normal;
  if (!texto) return json({ error: "texto_obrigatorio", message: "Escreva o texto da narração." }, 400);
  const chaves = chavesGemini(env);
  if (!chaves.length) return json({ error: "gemini_key_missing", message: "O Nexus está sem a chave do Gemini." }, 500);
  if (!env.MEDIA) return json({ error: "r2_unavailable" }, 503);
  const modelos = env.REELS_TTS_MODEL ? [String(env.REELS_TTS_MODEL)] : TTS_MODELOS;
  let ultimo = "";
  // Várias chaves grátis (uma por conta Google): quando o limite de uma acaba (429), usa a próxima.
  for (const key of chaves) {
  // chave no limite (429), recusada (401/403) ou inválida (400): tenta a próxima; outro erro: para
  if (ultimo && !["429", "403", "401", "400"].includes(ultimo)) break;
  ultimo = "";
  for (const modelo of modelos) {
    let r;
    try {
      r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + modelo + ":generateContent", {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          contents: [{ parts: [{ text: jeito + " " + texto }] }],
          generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voz } } } }
        }),
        signal: AbortSignal.timeout(60000)
      });
    } catch { ultimo = "rede"; continue; }
    if (!r.ok) { ultimo = String(r.status); if (r.status === 404) continue; break; }
    const data = await r.json().catch(() => null);
    const part = data?.candidates?.[0]?.content?.parts?.find(p => p?.inlineData?.data);
    if (!part) { ultimo = "sem_audio"; continue; }
    const rate = Number(String(part.inlineData.mimeType || "").match(/rate=(\d+)/)?.[1] || 24000);
    const pcm = Uint8Array.from(atob(part.inlineData.data), c => c.charCodeAt(0));
    const wav = wavDePcm(pcm, rate);
    const k = "posts/reels-editor/audio/voz-" + crypto.randomUUID() + ".wav";
    await env.MEDIA.put(k, wav, { httpMetadata: { contentType: "audio/wav", cacheControl: "public, max-age=31536000, immutable" } });
    return json({ ok: true, url: publicBase(env) + "/media/" + k, segundos: Math.round(pcm.length / 2 / rate * 10) / 10 }, 201);
  }
  }
  console.error("reels_editor_tts_failed", { ultimo });
  // sem nenhuma chave que funcione (limite ou recusada): o editor troca sozinho para a voz da Microsoft
  const semGemini = ["429", "403", "401", "400"].includes(ultimo);
  const msg = semGemini ? "A voz do Gemini não está disponível agora (" + ultimo + "). O vídeo vai com a voz da Microsoft (sem limite)." : "Não consegui gerar a voz agora (" + ultimo + "). Tente de novo.";
  return json({ error: semGemini ? "limite_gemini" : "tts_failed", message: msg }, 502);
}

// Chaves do Gemini para a voz: GEMINI_TTS_KEYS (várias, separadas por vírgula ou linha) e depois a GEMINI_API_KEY.
export function chavesGemini(env) {
  const lista = String(env.GEMINI_TTS_KEYS || "").split(/[\s,;]+/).map(k => k.trim()).filter(Boolean);
  const principal = String(env.GEMINI_API_KEY || "").trim();
  if (principal) lista.push(principal);
  return [...new Set(lista)].slice(0, 20);
}

// Excluir vídeo (Rodrigo, 10/12/2026): tira da lista e apaga o MP4 e a capa do editor.
// A cópia que já foi para o painel do cliente não é tocada.
async function excluirVideo(request, env) {
  const body = await request.json().catch(() => ({}));
  const id = String(body?.id || "");
  if (!/^\d{8}-[0-9a-f]{8}$/.test(id)) return json({ error: "id_invalido", message: "Vídeo não encontrado." }, 400);
  const jobs = await lerJobs(env);
  const i = jobs.findIndex(j => j.id === id);
  if (i < 0) return json({ error: "nao_encontrado", message: "Vídeo não encontrado." }, 404);
  jobs.splice(i, 1);
  await gravarJobs(env, jobs);
  if (env.MEDIA) {
    await env.MEDIA.delete(["posts/reels-editor/videos/" + id + ".mp4", "posts/reels-editor/videos/" + id + ".jpg"]).catch(() => {});
  }
  return json({ ok: true });
}

// Música: "" (sem), id da lista (biblioteca:animada) ou arquivo que subiu pelo editor.
export function musicaValida(valor, base) {
  const v = typeof valor === "string" ? valor.trim() : "";
  if (!v) return "";
  const m = v.match(/^biblioteca:([a-z]+)$/);
  if (m) { if (REELS_MUSICAS.some(x => x.id === m[1])) return v; throw new Error("musica_invalida"); }
  return audioValido(v, base);
}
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
    if (c.tipo === "cor") {
      campos[c.id] = /^#[0-9a-f]{6}$/i.test(bruto) ? bruto.toLowerCase() : c.padrao;
      continue;
    }
    if (c.tipo === "elenco") {  // "noite:123,456;dono:789": quem aparece, na ordem
      campos[c.id] = /^[a-z]{3,10}:\d{5,9}(?:,\d{5,9})*(?:;[a-z]{3,10}:\d{5,9}(?:,\d{5,9})*)*$/.test(bruto) && bruto.length < 900 ? bruto : "";
      continue;
    }
    if (c.tipo === "opcao") {  // lista fechada (Histórias com cenas reais)
      campos[c.id] = c.opcoes.some(o => o.id === bruto) ? bruto : c.padrao;
      continue;
    }
    if (c.tipo === "texto") {
      const valor = (bruto || c.padrao || "").replace(/[\u0000-\u001f]/g, " ").slice(0, c.max || 120);
      campos[c.id] = valor;
    } else if (bruto) {
      // foto do Banco de imagens do editor (arquivo fixo do painel, ex.: /banco/adimax/origens/muse/select.jpg)
      if (/^\/banco\/[a-z0-9][a-z0-9/_.-]*\.(?:jpg|jpeg|png|webp|mp4|webm)$/.test(bruto) && !bruto.includes("..") && base) {
        campos[c.id] = base + bruto;
        continue;
      }
      // arte que já está no painel de um cliente (16/12/2026, GILTEC: as fotos dos equipamentos são as artes da Sheila)
      if (/^\/media\/posts\/[a-z0-9-]+\/upload-(?:feed|story)-[0-9a-f-]{36}\/(?:imagem|story)\.jpg$/.test(bruto) && base) {
        campos[c.id] = base + bruto;
        continue;
      }
      if (!base || !bruto.startsWith(prefixo) || bruto.includes("..")) throw new Error("imagem_invalida:" + c.id);
      campos[c.id] = bruto;
    } else if (c.padrao === "") {
      campos[c.id] = ""; // esconde (ex.: logo opcional)
    } // padrao null: fica a imagem que vem no modelo
  }
  return campos;
}

// Histórias com cenas reais (01/01/2027): cada linha da fala é uma cena, então a fala precisa ter as linhas da história.
export function conferirHistoria(modelo, campos, texto) {
  const h = modelo?.historias?.[campos?.historia];
  if (!h) return "";
  const n = texto ? texto.split("\n").length : 0;
  if (!n) return "Esta história precisa da narração.";
  return n === h.linhas.length ? "" : "Esta história tem " + h.linhas.length + " linhas de fala e a sua está com " + n + ". Pode trocar as palavras, mas deixe uma frase em cada linha.";
}

const usadosNs = cliente => "reels-usados:" + cliente;
// cenas (01/01/2027): pessoas, falas, formatos e cores das Histórias com cenas reais, da mais antiga para a mais nova
const usadosVazio = () => ({ produtos: [], linhas: [], pets: [], cenas: [] });
const clienteUsadosValido = c => /^[a-z0-9-]{2,40}$/.test(String(c || ""));

export async function lerUsados(env, cliente) {
  const row = await env.DB.prepare(
    "SELECT value_json FROM nexus_state WHERE namespace=?1 AND item_key='usados' AND client_id='' LIMIT 1"
  ).bind(usadosNs(cliente)).first().catch(() => null);
  const out = usadosVazio();
  try {
    const v = JSON.parse(String(row?.value_json || "{}"));
    for (const k of Object.keys(out)) if (Array.isArray(v[k])) out[k] = v[k].map(String);
  } catch { /* vazio */ }
  return out;
}

// Junta o que acabou de ser usado. zerar: true começa a rodada nova (todas as rações já foram usadas).
export function juntarUsados(atual, novo, zerar = {}) {
  const out = usadosVazio();
  for (const k of Object.keys(out)) {
    const antes = zerar[k] ? [] : (atual[k] || []);
    const add = (Array.isArray(novo?.[k]) ? novo[k] : []).map(x => String(x).slice(0, 200)).filter(Boolean);
    const lista = antes.filter(x => !add.includes(x)).concat(add);
    out[k] = lista.slice(-USADOS_LIMITE[k]);
  }
  return out;
}

async function usados(request, env, url) {
  if (request.method === "GET") {
    const cliente = url.searchParams.get("cliente");
    if (!clienteUsadosValido(cliente)) return json({ error: "cliente_invalido" }, 400);
    return json({ ok: true, usados: await lerUsados(env, cliente) });
  }
  const body = await request.json().catch(() => ({}));
  if (!clienteUsadosValido(body?.cliente)) return json({ error: "cliente_invalido" }, 400);
  const z = body?.zerar && typeof body.zerar === "object" ? body.zerar : {};
  const zerar = { produtos: z.produtos === true, linhas: z.linhas === true, pets: z.pets === true };
  const novo = juntarUsados(await lerUsados(env, body.cliente), body, zerar);
  await env.DB.prepare(
    `INSERT INTO nexus_state(namespace, item_key, client_id, value_json, updated_at)
     VALUES(?1, 'usados', '', ?2, CURRENT_TIMESTAMP)
     ON CONFLICT(namespace, item_key, client_id) DO UPDATE SET value_json=excluded.value_json, updated_at=CURRENT_TIMESTAMP`
  ).bind(usadosNs(body.cliente), JSON.stringify(novo)).run();
  return json({ ok: true, usados: novo });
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
      videoUrl: j.videoUrl || "", capaUrl: j.capaUrl || "", cliente: j.cliente || "", chamada: j.chamada || "",
      enviadoPara: j.enviadoPara || "", enviadoEm: j.enviadoEm || ""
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

async function salvarAudio(request, env) {
  if (!env.MEDIA) return json({ error: "r2_unavailable" }, 503);
  const form = await request.formData().catch(() => null);
  const file = form?.get("audio");
  if (!file || typeof file === "string") return json({ error: "audio_obrigatorio", message: "Escolha um áudio." }, 400);
  const ext = AUDIO_TYPES[file.type];
  if (!ext) return json({ error: "tipo_invalido", message: "Use MP3, WAV, M4A ou OGG." }, 400);
  if (file.size > MAX_AUDIO) return json({ error: "audio_grande", message: "Áudio maior que 15 MB." }, 400);
  const key = "posts/reels-editor/audio/" + crypto.randomUUID() + "." + ext;
  await env.MEDIA.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type, cacheControl: "public, max-age=31536000, immutable" } });
  return json({ ok: true, url: publicBase(env) + "/media/" + key }, 201);
}

// Áudio opcional: só aceita arquivo que subiu pelo editor.
export function audioValido(valor, base) {
  const v = typeof valor === "string" ? valor.trim() : "";
  if (!v) return "";
  if (!base || !v.startsWith(base + "/media/posts/reels-editor/audio/") || v.includes("..")) throw new Error("audio_invalido");
  return v;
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
  let musica, voz;
  try { musica = musicaValida(body?.musica, base); voz = audioValido(body?.voz, base); }
  catch { return json({ error: "audio_invalido", message: "Escolha a música e a voz pelo editor." }, 400); }
  // voz da Microsoft: só vale sem a voz pronta do Gemini (uma ou outra)
  // com a voz pronta do Gemini, o texto vai só para o GitHub saber onde começa cada cena
  const ms = voz ? { texto: textoCenas(body?.vozTexto), voz: "" } : narracaoMs(body?.vozTexto, body?.vozMs);
  const erroHistoria = conferirHistoria(modelo, campos, ms.texto);
  if (erroHistoria) return json({ error: "fala_invalida", message: erroHistoria }, 400);
  const velocidade = VELOCIDADES_VOZ.includes(String(body?.velocidade ?? "1")) ? String(body?.velocidade ?? "1") : "1";
  const ghToken = String(env.GITHUB_ACTIONS_TOKEN || env.GITHUB_TOKEN || "").trim();
  if (!ghToken) return json({ error: "github_token_missing", message: "O Nexus está sem a chave do GitHub." }, 500);

  const id = new Date().toISOString().slice(0, 10).replace(/-/g, "") + "-" + crypto.randomUUID().slice(0, 8);
  const token = crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");
  const jobs = await lerJobs(env);
  const cliente = /^[a-z0-9:-]{2,60}$/.test(String(body?.cliente || "")) ? String(body.cliente) : "";
  const chamada = String(modelo.historias?.[campos.historia]?.chamada || campos.titulo2 || campos.titulo || campos.headlineTop || campos.titleL1 || "").slice(0, 80);
  jobs.push({ id, modelo: modelo.id, titulo: modelo.titulo, criadoEm: new Date().toISOString(), status: "gerando",
    comMusica: Boolean(musica), comVoz: Boolean(voz || (ms.texto && ms.voz)), vozMs: ms.voz, cliente, chamada, token });
  await gravarJobs(env, jobs);

  const [owner, name] = String(env.GITHUB_INGEST_REPOSITORY || "flowarts2027-art/SERVIDOR-NEXUS-2.0").trim().split("/");
  let resp;
  try {
    resp = await fetch(`https://api.github.com/repos/${owner}/${name}/dispatches`, {
      method: "POST",
      headers: { authorization: `Bearer ${ghToken}`, accept: "application/vnd.github+json", "content-type": "application/json", "user-agent": "NEXUS-Reels-Editor" },
      body: JSON.stringify({ event_type: "reels-editor-render", client_payload: {
        job_id: id, modelo: modelo.id, campos: JSON.stringify(campos), musica, voz, voz_texto: ms.texto, voz_ms: ms.voz,
        voz_velocidade: velocidade, callback_url: base + CALLBACK_PATH, callback_token: token } }),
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

// Manda o Reels pronto para o painel do cliente: mesmo caminho do envio do Master (espera a aprovação do
// cliente, já com o dia e a hora escolhidos no editor) e legenda pronta do nicho, com a chamada do vídeo na primeira linha.
async function enviarAoCliente(request, env) {
  const body = await request.json().catch(() => ({}));
  const jobs = await lerJobs(env);
  const job = jobs.find(j => j.id === String(body?.id || ""));
  if (!job || job.status !== "pronto") return json({ error: "video_nao_pronto", message: "Esse vídeo ainda não está pronto." }, 400);
  const clientId = String(body?.clientId || job.cliente || "").trim();
  if (!/^[a-z0-9:-]{2,60}$/.test(clientId)) return json({ error: "cliente_invalido", message: "Escolha o cliente." }, 400);
  if (!env.MEDIA) return json({ error: "r2_unavailable" }, 503);
  const video = await env.MEDIA.get("posts/reels-editor/videos/" + job.id + ".mp4");
  const capa = await env.MEDIA.get("posts/reels-editor/videos/" + job.id + ".jpg");
  if (!video || !capa) return json({ error: "sem_capa", message: "Este vídeo é de antes da capa automática. Gere de novo para enviar." }, 400);
  // Dia e hora (Rodrigo, 11/12/2026): o Reels chegava "data a definir". Agora o Master escolhe o dia e a hora
  // no editor e o vídeo chega com data, esperando a aprovação do cliente.
  const dia = String(body?.dia || "").trim(), hora = String(body?.hora || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || !/^\d{2}:\d{2}$/.test(hora)) return json({ error: "sem_data", message: "Escolha o dia e a hora do Reels." }, 400);
  const form = new FormData();
  form.set("clientId", clientId);
  form.set("type", "reel");
  form.set("date", dia);
  form.set("time", hora);
  form.set("noDuplicate", "1");
  form.set("approval", "cliente");
  form.set("video", new File([await video.arrayBuffer()], "reel.mp4", { type: "video/mp4" }));
  form.set("cover", new File([await capa.arrayBuffer()], "capa.jpg", { type: "image/jpeg" }));
  const legenda = String(body?.legenda || "").trim().slice(0, 2000);
  if (legenda) form.set("caption", legenda);
  try {
    // sem legenda escrita: o Nexus usa a legenda pronta do nicho do cliente (nextCaption) e põe o código de pedido
    if (!legenda && job.chamada) {
      const client = clientId.startsWith("grupo:") ? null : await getClient(env, clientId).catch(() => null);
      if (client) form.set("caption", job.chamada + "\n\n" + await nextCaption(env, client, "reel"));
    }
    const r = await masterUpload(env, form);
    // vários painéis (12/12/2026): guarda todos para onde já foi, separados por vírgula
    job.enviadoPara = [...new Set(String(job.enviadoPara || "").split(",").filter(Boolean).concat(clientId))].join(","); job.enviadoEm = new Date().toISOString();
    await gravarJobs(env, jobs);
    return json({ ok: true, enviado: r?.id || r?.post?.id || true });
  } catch (e) {
    const msg = { client_invalid: "Esse cliente não existe no Nexus.", client_inactive: "Esse cliente está pausado.",
      slot_taken: "Já tem um post nesse horário. Escolha outra hora.", schedule_too_soon: "Escolha um horário pelo menos 10 minutos à frente.",
      schedule_invalid: "Escolha o dia e a hora do Reels." }[e?.message] || "Não deu para enviar (" + (e?.message || "erro") + ").";
    return json({ error: "envio_falhou", message: msg }, 400);
  }
}

// Rotas do Master (a sessão já foi conferida em index.js).
export async function handleReelsEditorMaster(request, env, url) {
  if (!url.pathname.startsWith("/api/master/reels-editor")) return null;
  const rota = url.pathname.slice("/api/master/reels-editor".length);
  if (rota === "/modelos" && request.method === "GET") return json({ ok: true, modelos: REELS_MODELOS, musicas: REELS_MUSICAS, vozes: REELS_VOZES });
  if (rota === "/voz" && request.method === "POST") return gerarVoz(request, env);
  if (rota === "/enviar" && request.method === "POST") return enviarAoCliente(request, env);
  if (rota === "/imagem" && request.method === "POST") return salvarImagem(request, env);
  if (rota === "/audio" && request.method === "POST") return salvarAudio(request, env);
  if (rota === "/gerar" && request.method === "POST") return gerar(request, env);
  if (rota === "/excluir" && request.method === "POST") return excluirVideo(request, env);
  if (rota === "/usados" && (request.method === "GET" || request.method === "POST")) return usados(request, env, url);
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
  if (request.headers.get("x-nexus-capa")) {  // capa (foto do vídeo) chega antes do vídeo; o token continua valendo
    const t = Number(request.headers.get("content-length") || 0);
    if (!t || t > 5 * 1024 * 1024) return json({ error: "invalid_cover_size" }, 400);
    const kc = "posts/reels-editor/videos/" + id + ".jpg";
    await env.MEDIA.put(kc, request.body, { httpMetadata: { contentType: "image/jpeg", cacheControl: "public, max-age=31536000, immutable" } });
    job.capaUrl = publicBase(env) + "/media/" + kc;
    await gravarJobs(env, jobs);
    return json({ ok: true }, 201);
  }
  const tamanho = Number(request.headers.get("content-length") || 0);
  if (!tamanho || tamanho > 60 * 1024 * 1024) return json({ error: "invalid_video_size" }, 400);
  const key = "posts/reels-editor/videos/" + id + ".mp4";
  await env.MEDIA.put(key, request.body, { httpMetadata: { contentType: "video/mp4", cacheControl: "public, max-age=31536000, immutable" } });
  Object.assign(job, { status: "pronto", videoUrl: publicBase(env) + "/media/" + key, prontoEm: new Date().toISOString(), token: "" });
  await gravarJobs(env, jobs);
  return json({ ok: true, videoUrl: job.videoUrl }, 201);
}
