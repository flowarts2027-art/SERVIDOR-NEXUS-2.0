import { createHash } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { conferirHistoria, handleReelsEditorMaster, handleReelsEditorCallback, montarCampos, modeloPorId, jobsView, musicaValida, REELS_VOZES, narracaoMs, chavesGemini } from "../src/reels-editor.js";
import { REELS_MODELOS } from "../src/reels-catalog.js";

const BASE = "https://nexus.test";

function fakeEnv() {
  const state = new Map();
  const media = new Map();
  const DB = {
    prepare(sql) {
      let args = [];
      return {
        bind(...a) { args = a; return this; },
        async first() { const v = state.get(args[0]); return v ? { value_json: v } : null; },
        async run() { if (/INSERT INTO nexus_state/.test(sql)) state.set(args[0], args[1]); return {}; }
      };
    }
  };
  const MEDIA = { async put(key, body) { media.set(key, body); } };
  return { DB, MEDIA, PUBLIC_BASE_URL: BASE, GITHUB_ACTIONS_TOKEN: "gh", _media: media };
}

const call = (fn, env, path, init = {}) => fn(new Request(BASE + path, init), env, new URL(BASE + path));

test("catálogo: 13 modelos em pé, todos com rótulos e padrões em português", () => {
  assert.equal(REELS_MODELOS.length, 13);
  for (const m of REELS_MODELOS) {
    assert.equal(m.altura, 1920);
    assert.ok(m.campos.length > 0);
    for (const c of m.campos) {
      assert.ok(c.rotulo);
      // ingrediente e vitamina vêm vazios de propósito: sem dado oficial, nada aparece (nunca um texto inventado)
      const opcional = /^(nutriente|nomeIngrediente|nomeMolecula|beneficio|nomeEquipamento|vantagem)\d$/.test(c.id);
      if (c.tipo === "texto") assert.ok((c.padrao || opcional) && c.max >= 40, m.id + "." + c.id);
    }
  }
  // Sem modelos que imitam marcas de terceiros
  for (const proibido of ["spotify-card", "chatgpt-exchange", "claude-exchange", "tiktok-follow", "instagram-follow", "slack-notification-ad"]) {
    assert.equal(modeloPorId(proibido), null);
  }
});

test("montarCampos: texto vazio usa o padrão, logo vazia some, imagem de fora é recusada", () => {
  const m = modeloPorId("notification-cascade");
  const campos = montarCampos(m, { message1: "  Oi\n tudo bem?  " }, BASE);
  assert.equal(campos.message1, "Oi  tudo bem?");
  assert.equal(campos.notifTitle, "Novo cliente");
  assert.equal(campos.brandLogo, "");
  assert.throws(() => montarCampos(m, { brandLogo: "https://evil.example/x.png" }, BASE), /imagem_invalida/);
  const ok = montarCampos(m, { brandLogo: BASE + "/media/posts/reels-editor/img/a.png" }, BASE);
  assert.equal(ok.brandLogo, BASE + "/media/posts/reels-editor/img/a.png");
  const s = modeloPorId("share-sheet-carousel");
  assert.ok(!("slideImage1" in montarCampos(s, {}, BASE)), "foto vazia usa a do modelo");
});

test("gerar: manda ao GitHub e o retorno com o token certo deixa o vídeo pronto", async (t) => {
  const env = fakeEnv();
  let enviado = null;
  t.mock.method(globalThis, "fetch", async (url, init) => { enviado = { url, body: JSON.parse(init.body) }; return new Response(null, { status: 204 }); });
  const r = await call(handleReelsEditorMaster, env, "/api/master/reels-editor/gerar", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ modelo: "notification-cascade", campos: { message1: "Teste" } }) });
  assert.equal(r.status, 202);
  const { id } = await r.json();
  assert.match(enviado.url, /\/dispatches$/);
  assert.equal(enviado.body.event_type, "reels-editor-render");
  assert.equal(JSON.parse(enviado.body.client_payload.campos).message1, "Teste");
  const token = enviado.body.client_payload.callback_token;

  const lista = await (await call(handleReelsEditorMaster, env, "/api/master/reels-editor/videos")).json();
  assert.equal(lista.videos[0].status, "gerando");
  assert.ok(!("token" in lista.videos[0]), "token não vai para a tela");

  const ruim = await call(handleReelsEditorCallback, env, "/api/internal/reels-editor/upload", {
    method: "PUT", headers: { "x-nexus-job-id": id, "x-nexus-callback-token": "errado", "content-length": "3" }, body: "abc" });
  assert.equal(ruim.status, 401);

  const bom = await call(handleReelsEditorCallback, env, "/api/internal/reels-editor/upload", {
    method: "PUT", headers: { "x-nexus-job-id": id, "x-nexus-callback-token": token, "content-length": "3" }, body: "abc" });
  assert.equal(bom.status, 201);
  assert.ok(env._media.has("posts/reels-editor/videos/" + id + ".mp4"));
  const depois = await (await call(handleReelsEditorMaster, env, "/api/master/reels-editor/videos")).json();
  assert.equal(depois.videos[0].status, "pronto");

  const repetido = await call(handleReelsEditorCallback, env, "/api/internal/reels-editor/upload", {
    method: "PUT", headers: { "x-nexus-job-id": id, "x-nexus-callback-token": token, "content-length": "3" }, body: "abc" });
  assert.equal(repetido.status, 401, "token vale uma vez só");
});

test("gerar: modelo inexistente e GitHub recusando viram erro claro", async (t) => {
  const env = fakeEnv();
  const r1 = await call(handleReelsEditorMaster, env, "/api/master/reels-editor/gerar", { method: "POST", body: JSON.stringify({ modelo: "nao-existe" }) });
  assert.equal(r1.status, 400);
  t.mock.method(globalThis, "fetch", async () => new Response("no", { status: 403 }));
  const r2 = await call(handleReelsEditorMaster, env, "/api/master/reels-editor/gerar", { method: "POST", body: JSON.stringify({ modelo: "notes-reveal" }) });
  assert.equal(r2.status, 502);
  const lista = await (await call(handleReelsEditorMaster, env, "/api/master/reels-editor/videos")).json();
  assert.equal(lista.videos[0].status, "erro");
});

test("pedido parado há mais de 30 minutos aparece como erro", () => {
  const v = jobsView([{ id: "x", status: "gerando", criadoEm: "2026-12-10T10:00:00Z", token: "t" }], Date.parse("2026-12-10T10:31:00Z"));
  assert.equal(v[0].status, "erro");
});

test("rotas do editor exigem login do Master e o retorno fica fora do login", () => {
  const index = fs.readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
  assert.match(index, /startsWith\("\/api\/master\/reels-editor"\)\) \{\s*const master = await resolveMasterSession/);
  assert.match(index, /handleReelsEditorCallback\(request, env, url\)/);
  const wf = fs.readFileSync(new URL("../../.github/workflows/reels-editor-render.yml", import.meta.url), "utf8");
  assert.match(wf, /reels-editor-render/);
  assert.match(wf, /case "\$CALLBACK_URL" in https:\/\/servidor-nexus\.diamantehinode2015\.workers\.dev\/api\/internal\/reels-editor\/upload/);
});

test("todo modelo tem pelo menos um lugar para foto (ração, pet, produto)", () => {
  for (const m of REELS_MODELOS.filter(x => !x.historias)) assert.ok(m.campos.some(c => c.tipo === "imagem" && c.id !== "brandLogo"), m.id);
});

test("música: lista própria, arquivo do editor ou nada; o resto é recusado", () => {
  assert.equal(musicaValida("", BASE), "");
  assert.equal(musicaValida("biblioteca:animada", BASE), "biblioteca:animada");
  assert.throws(() => musicaValida("biblioteca:nao-existe", BASE));
  assert.throws(() => musicaValida("https://evil.example/m.mp3", BASE));
  const u = BASE + "/media/posts/reels-editor/audio/a.mp3";
  assert.equal(musicaValida(u, BASE), u);
  for (const f of ["animada", "calma", "corporativa", "urgente"]) assert.ok(fs.existsSync(new URL("../../public/reels-musicas/" + f + ".mp3", import.meta.url)), f);
});

test("voz: Gemini devolve PCM e o editor guarda um WAV; voz padrão é a Algieba", async (t) => {
  const env = { ...fakeEnv(), GEMINI_API_KEY: "k" };
  let pedido = null;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    pedido = { url, body: JSON.parse(init.body) };
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/L16;codec=pcm;rate=24000", data: btoa("\u0000\u0000".repeat(24000)) } }] } }] }), { status: 200 });
  });
  const r = await call(handleReelsEditorMaster, env, "/api/master/reels-editor/voz", { method: "POST", body: JSON.stringify({ texto: "Ração nova chegou", voz: "inventada", jeito: "animado" }) });
  assert.equal(r.status, 201);
  const d = await r.json();
  assert.equal(d.segundos, 1);
  assert.equal(pedido.body.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, "Algieba");
  assert.match(pedido.body.contents[0].parts[0].text, /energetic[\s\S]*Ração nova chegou/);
  const key = [...env._media.keys()].find(k => k.startsWith("posts/reels-editor/audio/voz-"));
  const wav = env._media.get(key);
  assert.equal(String.fromCharCode(...wav.slice(0, 4)), "RIFF");
  assert.equal(wav.length, 44 + 48000);
  assert.equal(REELS_VOZES.find(v => !/^(ms|clone):/.test(v.id)).id, "Algieba");
});

test("voz: limite do Gemini vira aviso claro", async (t) => {
  const env = { ...fakeEnv(), GEMINI_API_KEY: "k" };
  t.mock.method(globalThis, "fetch", async () => new Response("quota", { status: 429 }));
  const r = await call(handleReelsEditorMaster, env, "/api/master/reels-editor/voz", { method: "POST", body: JSON.stringify({ texto: "oi" }) });
  assert.equal(r.status, 502);
  assert.match((await r.json()).message, /limite/);
});

test("gerar manda música e voz ao GitHub", async (t) => {
  const env = fakeEnv();
  let enviado = null;
  t.mock.method(globalThis, "fetch", async (url, init) => { enviado = JSON.parse(init.body); return new Response(null, { status: 204 }); });
  const voz = BASE + "/media/posts/reels-editor/audio/voz-1.wav";
  const r = await call(handleReelsEditorMaster, env, "/api/master/reels-editor/gerar", { method: "POST", body: JSON.stringify({ modelo: "notes-reveal", musica: "biblioteca:calma", voz }) });
  assert.equal(r.status, 202);
  assert.equal(enviado.client_payload.musica, "biblioteca:calma");
  assert.equal(enviado.client_payload.voz, voz);
  assert.ok(Object.keys(enviado.client_payload).length <= 10, "GitHub aceita no máximo 10 campos");
  const ruim = await call(handleReelsEditorMaster, env, "/api/master/reels-editor/gerar", { method: "POST", body: JSON.stringify({ modelo: "notes-reveal", voz: "https://evil.example/v.wav" }) });
  assert.equal(ruim.status, 400);
});

test("modelos de ração: cor do cliente aceita só #rrggbb e todo modelo tem prévia na galeria", () => {
  const m = modeloPorId("produto-destaque");
  assert.ok(m, "produto em destaque no catálogo");
  assert.ok(modeloPorId("vitrine-da-linha"), "vitrine no catálogo");
  assert.equal(montarCampos(m, { corFundo: "#0A4A5C" }, BASE).corFundo, "#0a4a5c");
  assert.equal(montarCampos(m, { corFundo: "vermelho; background:url(x)" }, BASE).corFundo, "#0d3b66");
  for (const x of REELS_MODELOS) {
    assert.ok(fs.existsSync(new URL("../../public/reels-modelos/" + x.id + ".mp4", import.meta.url)), x.id);
  }
  const v = montarCampos(modeloPorId("vitrine-da-linha"), {}, BASE);
  assert.equal(v.imagem2, "", "embalagem vazia sai do giro");
  assert.ok(!("imagem1" in v), "a primeira usa o exemplo quando vazia");
});

test("banco de imagens: foto do banco vira endereço do Nexus; caminho estranho é recusado", () => {
  const m = modeloPorId("produto-destaque");
  const ok = montarCampos(m, { imagem: "/banco/adimax/origens/muse/select.jpg" }, BASE);
  assert.equal(ok.imagem, BASE + "/banco/adimax/origens/muse/select.jpg");
  assert.throws(() => montarCampos(m, { imagem: "/banco/../segredo.jpg" }, BASE));
  assert.throws(() => montarCampos(m, { imagem: "/banco/x.svg" }, BASE));
  assert.throws(() => montarCampos(m, { imagem: "//evil.example/banco/x.jpg" }, BASE));
});

test("banco de imagens: índice aponta só para arquivos que existem, sem Qualidy", () => {
  const idx = JSON.parse(fs.readFileSync(new URL("../../public/banco/indice.json", import.meta.url), "utf8"));
  assert.ok(idx.imagens.length >= 200);
  for (const b of idx.imagens) {
    // arte pronta do painel de um cliente (GILTEC, 16/12/2026): fica no servidor, não no repositório
    if (/^\/media\/posts\/[a-z0-9-]+\/upload-(?:feed|story)-[0-9a-f-]{36}\/(?:imagem|story)\.jpg$/.test(b.arquivo)) continue;
    assert.ok(fs.existsSync(new URL("../../public" + b.arquivo, import.meta.url)), b.arquivo);
    assert.ok(!/qualidy/i.test(b.nome + b.arquivo), b.nome);
    assert.match(b.arquivo, /^\/banco\/[a-z0-9][a-z0-9/_.-]*\.(?:jpg|jpeg|png|webp|mp4|webm)$/);
  }
});

test("vitrine: até 20 embalagens com pet de cada uma; produto em destaque com foto do pet", () => {
  const v = modeloPorId("vitrine-da-linha");
  assert.equal(v.campos.filter(c => /^imagem\d+$/.test(c.id)).length, 20);
  assert.equal(v.campos.filter(c => /^pet\d+$/.test(c.id)).length, 20);
  assert.equal(v.duracaoVariavel, true);
  const campos = montarCampos(v, { pet3: "/banco/adimax/origens/muse/select.jpg" }, BASE);
  assert.equal(campos.pet1, "", "pet vazio fica escondido");
  assert.equal(campos.pet3, BASE + "/banco/adimax/origens/muse/select.jpg");
  assert.ok(modeloPorId("produto-destaque").campos.some(c => c.id === "fotoPet"));
});

test("banco: raças marcadas existem na lista de raças e perfis de cliente apontam para campos que existem", () => {
  const D = JSON.parse(fs.readFileSync(new URL("../../public/banco/indice.json", import.meta.url), "utf8"));
  for (const b of D.imagens) for (const r of b.raca || []) assert.ok(D.racas[r], r);
  const C = JSON.parse(fs.readFileSync(new URL("../../public/reels-clientes.json", import.meta.url), "utf8"));
  assert.ok(C.clientes.some(c => c.id === "adimax" && c.banco === "Adimax"));
  for (const c of C.clientes) for (const [mid, campos] of Object.entries(c.modelos || {})) {
    const m = modeloPorId(mid); assert.ok(m, mid);
    for (const k of Object.keys(campos)) assert.ok(m.campos.some(x => x.id === k), mid + "." + k);
  }
});

test("capa chega antes do vídeo sem gastar o token; enviar sem capa pede para gerar de novo", async (t) => {
  const env = fakeEnv();
  let enviado = null;
  t.mock.method(globalThis, "fetch", async (url, init) => { enviado = JSON.parse(init.body); return new Response(null, { status: 204 }); });
  const r = await call(handleReelsEditorMaster, env, "/api/master/reels-editor/gerar", { method: "POST",
    body: JSON.stringify({ modelo: "produto-destaque", cliente: "adimax-eduardo-soares", campos: { titulo: "Linha Magnus" } }) });
  const { id } = await r.json();
  const token = enviado.client_payload.callback_token;
  const h = { "x-nexus-job-id": id, "x-nexus-callback-token": token, "content-length": "3" };
  const capa = await call(handleReelsEditorCallback, env, "/api/internal/reels-editor/upload", { method: "PUT", headers: { ...h, "x-nexus-capa": "1" }, body: "jpg" });
  assert.equal(capa.status, 201);
  assert.ok(env._media.has("posts/reels-editor/videos/" + id + ".jpg"));
  const lista = await (await call(handleReelsEditorMaster, env, "/api/master/reels-editor/videos")).json();
  assert.equal(lista.videos[0].cliente, "adimax-eduardo-soares");
  assert.equal(lista.videos[0].chamada, "Linha Magnus");
  // vídeo pronto, mas a capa some (vídeo antigo): envio recusa com mensagem clara
  const vid = await call(handleReelsEditorCallback, env, "/api/internal/reels-editor/upload", { method: "PUT", headers: h, body: "mp4" });
  assert.equal(vid.status, 201);
  env.MEDIA.get = async key => (key.endsWith(".mp4") ? { arrayBuffer: async () => new ArrayBuffer(3) } : null);
  const sem = await call(handleReelsEditorMaster, env, "/api/master/reels-editor/enviar", { method: "POST", body: JSON.stringify({ id }) });
  assert.equal(sem.status, 400);
  assert.match((await sem.json()).message, /Gere de novo/);
  const nao = await call(handleReelsEditorMaster, env, "/api/master/reels-editor/enviar", { method: "POST", body: JSON.stringify({ id: "nao-existe" }) });
  assert.equal(nao.status, 400);
  // com capa, mas sem dia e hora: não manda "data a definir" (Rodrigo, 11/12/2026)
  env.MEDIA.get = async () => ({ arrayBuffer: async () => new ArrayBuffer(3) });
  const semData = await call(handleReelsEditorMaster, env, "/api/master/reels-editor/enviar", { method: "POST", body: JSON.stringify({ id }) });
  assert.equal(semData.status, 400);
  assert.equal((await semData.json()).error, "sem_data");
});

test("variações de texto dos clientes só usam campos que existem no modelo", () => {
  const C = JSON.parse(fs.readFileSync(new URL("../../public/reels-clientes.json", import.meta.url), "utf8"));
  for (const c of C.clientes) for (const [mid, campos] of Object.entries(c.variacoes || {})) {
    const m = modeloPorId(mid); assert.ok(m, mid);
    for (const [k, ops] of Object.entries(campos)) { assert.ok(m.campos.some(x => x.id === k), mid + "." + k); assert.ok(ops.length >= 2, mid + "." + k); }
  }
  assert.equal(C.clientes.find(c => c.id === "adimax").nexus, "adimax-eduardo-soares");
});

test("vídeo curto do banco (pet comendo) entra no lugar da foto; vídeo de fora não", () => {
  const m = modeloPorId("produto-destaque");
  const c = montarCampos(m, { fotoPet: "/banco/pets/videos/labrador.mp4" }, "https://nexus.test");
  assert.equal(c.fotoPet, "https://nexus.test/banco/pets/videos/labrador.mp4");
  assert.throws(() => montarCampos(m, { fotoPet: "https://outro.site/pet.mp4" }, "https://nexus.test"));
  assert.throws(() => montarCampos(m, { fotoPet: "/banco/../x.mp4" }, "https://nexus.test"));
});

test("ingredientes da ração: vídeos dos ingredientes e composição oficial no banco, modelo com 3 ingredientes, cada um com sua molécula", () => {
  const m = modeloPorId("ingredientes-da-racao");
  assert.ok(m.duracaoVariavel);
  for (const k of [1, 2, 3]) assert.ok(m.campos.some(c => c.id === "ingrediente" + k && c.tipo === "imagem"));
  for (const k of [1, 2, 3]) assert.ok(m.campos.some(c => c.id === "molecula" + k) && m.campos.some(c => c.id === "nomeMolecula" + k));
  const idx = JSON.parse(fs.readFileSync(new URL("../../public/banco/indice.json", import.meta.url), "utf8"));
  const ings = idx.imagens.filter(b => b.tipo === "ingrediente");
  assert.ok(ings.length >= 12);
  const comp = JSON.parse(fs.readFileSync(new URL("../../public/banco/composicao.json", import.meta.url), "utf8"));
  assert.ok(Object.keys(comp).length >= 200);
  assert.ok(!Object.keys(comp).some(k => /qualidy/i.test(k)));
  for (const b of idx.imagens.filter(b => b.composicao)) assert.ok(comp[b.composicao], b.nome);
  // vídeo de ingrediente passa pela validação do servidor
  const c = montarCampos(m, { ingrediente1: "/banco/ingredientes/frango.mp4" }, "https://nexus.test");
  assert.equal(c.ingrediente1, "https://nexus.test/banco/ingredientes/frango.mp4");
});

test("moléculas em vídeo: banco com nutriente marcado e vídeo aceito pelo servidor", () => {
  const idx = JSON.parse(fs.readFileSync(new URL("../../public/banco/indice.json", import.meta.url), "utf8"));
  const mols = idx.imagens.filter(b => b.tipo === "molecula");
  assert.ok(mols.length >= 6);
  for (const b of mols) assert.match(b.nutriente, /^[a-z0-9-]+$/);
  const m = modeloPorId("ingredientes-da-racao");
  assert.ok(m.campos.some(c => c.id === "molecula1" && c.tipo === "imagem"));
  assert.equal(montarCampos(m, { molecula1: mols[0].arquivo }, "https://nexus.test").molecula1, "https://nexus.test" + mols[0].arquivo);
});

test("voz da Microsoft (sem limite): o texto vai ao GitHub; voz de fora da lista e voz junto com a do Gemini não vão", async (t) => {
  // cada linha é uma cena (11/12/2026): a quebra de linha fica, os espaços sobrando saem
  assert.deepEqual(narracaoMs("  Olá\n mundo  ", "ms:pt-BR-MacerioMultilingualNeural"), { texto: "Olá\nmundo", voz: "pt-BR-MacerioMultilingualNeural" });
  assert.deepEqual(narracaoMs("Um  dois\r\n\n\ttrês\u0007", "clone:algieba"), { texto: "Um dois\ntrês", voz: "clone-algieba" });
  assert.deepEqual(narracaoMs("Olá", "ms:en-US-GuyNeural"), { texto: "", voz: "" });
  assert.deepEqual(narracaoMs("", "ms:pt-BR-MacerioMultilingualNeural"), { texto: "", voz: "" });
  assert.equal(narracaoMs("x".repeat(5000), "ms:pt-BR-ThalitaMultilingualNeural").texto.length, 1200);
  assert.ok(REELS_VOZES.some(v => v.id === "ms:pt-BR-MacerioMultilingualNeural"));
  // 11/12/2026: a principal é a Algieba original do Gemini; a reserva sem limite é a Alex do Kaggle (Kokoro)
  assert.equal(REELS_VOZES[0].id, "Algieba", "a Algieba do Gemini é a principal");
  assert.equal(REELS_VOZES[1].id, "clone:alex", "a Alex do Kaggle vem logo depois");
  assert.deepEqual(narracaoMs("Olá", "clone:alex"), { texto: "Olá", voz: "clone-alex" });
  assert.deepEqual(narracaoMs("Olá", "clone:algieba"), { texto: "Olá", voz: "clone-algieba" });
  const env = fakeEnv();
  let enviado = null;
  t.mock.method(globalThis, "fetch", async (url, init) => { enviado = JSON.parse(init.body); return new Response(null, { status: 204 }); });
  const r = await call(handleReelsEditorMaster, env, "/api/master/reels-editor/gerar", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ modelo: "ingredientes-da-racao", campos: {}, vozTexto: "Narração longa dos benefícios.", vozMs: "ms:pt-BR-MacerioMultilingualNeural" }) });
  assert.equal(r.status, 202);
  assert.equal(enviado.client_payload.voz_texto, "Narração longa dos benefícios.");
  assert.equal(enviado.client_payload.voz_ms, "pt-BR-MacerioMultilingualNeural");
  assert.ok(Object.keys(enviado.client_payload).length <= 10, "o GitHub aceita no máximo 10 campos");
  const r2 = await call(handleReelsEditorMaster, env, "/api/master/reels-editor/gerar", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ modelo: "ingredientes-da-racao", campos: {}, voz: BASE + "/media/posts/reels-editor/audio/voz-1.wav", vozTexto: "outra", vozMs: "ms:pt-BR-MacerioMultilingualNeural" }) });
  assert.equal(r2.status, 202);
  assert.equal(enviado.client_payload.voz_ms, "", "com a voz do Gemini pronta, a da Microsoft não vai");
  assert.equal(enviado.client_payload.voz_texto, "outra", "o texto vai só para marcar onde começa cada cena");
});

test("ingredientes da ração: benefício de cada ingrediente, pet comendo e vídeo do tamanho da narração", () => {
  const m = modeloPorId("ingredientes-da-racao");
  for (const id of ["beneficio1", "beneficio2", "beneficio3", "fotoComendo", "fraseComendo"]) assert.ok(m.campos.some(c => c.id === id), id);
  const html = fs.readFileSync(new URL("../../scripts/video/modelos-hyperframes/ingredientes-da-racao/ingredientes-da-racao.html", import.meta.url), "utf8");
  assert.match(html, /duracaoAlvo/);
  const pd = fs.readFileSync(new URL("../../scripts/video/modelos-hyperframes/produto-destaque/produto-destaque.html", import.meta.url), "utf8");
  assert.match(pd, /duracaoAlvo/);
  const wf = fs.readFileSync(new URL("../../.github/workflows/reels-editor-render.yml", import.meta.url), "utf8");
  assert.match(wf, /duracaoAlvo/, "o GitHub mede a voz antes de montar o vídeo");
  assert.match(wf, /edge-tts/, "voz da Microsoft como reserva");
  assert.match(wf, /tirar_fundo\.py/, "embalagem sem margem branca");
});

test("voz do Gemini: várias chaves; quando uma chega no limite (429), usa a próxima", async (t) => {
  assert.deepEqual(chavesGemini({ GEMINI_TTS_KEYS: "a1, b2\nc3", GEMINI_API_KEY: "b2" }), ["a1", "b2", "c3"]);
  assert.deepEqual(chavesGemini({}), []);
  const env = Object.assign(fakeEnv(), { GEMINI_TTS_KEYS: "k1,k2" });
  const usadas = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    usadas.push(init.headers["x-goog-api-key"]);
    if (init.headers["x-goog-api-key"] === "k1") return new Response("{}", { status: 429 });
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/L16;rate=24000", data: btoa("\u0000\u0000".repeat(240)) } }] } }] }), { status: 200 });
  });
  const r = await call(handleReelsEditorMaster, env, "/api/master/reels-editor/voz", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ texto: "Olá", voz: "Algieba" }) });
  assert.equal(r.status, 201);
  assert.equal(usadas[0], "k1");
  assert.equal(usadas.at(-1), "k2");
});

test("excluir vídeo: tira da lista e apaga o MP4 e a capa", async (t) => {
  const env = fakeEnv();
  const apagados = [];
  env.MEDIA.delete = async (k) => { apagados.push(...[].concat(k)); };
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 204 }));
  const g = await call(handleReelsEditorMaster, env, "/api/master/reels-editor/gerar", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ modelo: "produto-destaque", campos: {} }) });
  assert.equal(g.status, 202);
  const { videos } = await (await call(handleReelsEditorMaster, env, "/api/master/reels-editor/videos")).json();
  const id = videos[0].id;
  const r = await call(handleReelsEditorMaster, env, "/api/master/reels-editor/excluir", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) });
  assert.equal(r.status, 200);
  assert.deepEqual(apagados, ["posts/reels-editor/videos/" + id + ".mp4", "posts/reels-editor/videos/" + id + ".jpg"]);
  const depois = await (await call(handleReelsEditorMaster, env, "/api/master/reels-editor/videos")).json();
  assert.equal(depois.videos.length, 0);
  const ruim = await call(handleReelsEditorMaster, env, "/api/master/reels-editor/excluir", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: "../x" }) });
  assert.equal(ruim.status, 400);
});

test("voz do Gemini: chave recusada (403) passa para a próxima chave", async (t) => {
  const env = Object.assign(fakeEnv(), { GEMINI_TTS_KEYS: "nova", GEMINI_API_KEY: "antiga" });
  const usadas = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    usadas.push(init.headers["x-goog-api-key"]);
    if (init.headers["x-goog-api-key"] === "nova") return new Response("{}", { status: 403 });
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/L16;rate=24000", data: btoa("\u0000\u0000".repeat(240)) } }] } }] }), { status: 200 });
  });
  const r = await call(handleReelsEditorMaster, env, "/api/master/reels-editor/voz", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ texto: "Olá", voz: "Algieba" }) });
  assert.equal(r.status, 201);
  assert.deepEqual([usadas[0], usadas.at(-1)], ["nova", "antiga"]);
});

test("usados: guarda por cliente o que já virou vídeo e começa a rodada nova quando pede", async () => {
  const env = fakeEnv();
  const post = body => call(handleReelsEditorMaster, env, "/api/master/reels-editor/usados", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const ler = async c => (await (await call(handleReelsEditorMaster, env, "/api/master/reels-editor/usados?cliente=" + c)).json()).usados;
  assert.deepEqual(await ler("adimax"), { produtos: [], linhas: [], pets: [], cenas: [] });
  await post({ cliente: "adimax", produtos: ["a", "b"], pets: ["/banco/pets/x.jpg"] });
  await post({ cliente: "adimax", produtos: ["c", "a"] });
  assert.deepEqual((await ler("adimax")).produtos, ["b", "c", "a"], "sem repetir na lista; o último usado fica no fim");
  assert.deepEqual((await ler("quatree")).produtos, [], "cada cliente tem a sua memória");
  await post({ cliente: "adimax", produtos: ["d"], zerar: { produtos: true } });
  const z = await ler("adimax");
  assert.deepEqual(z.produtos, ["d"]);
  assert.deepEqual(z.pets, ["/banco/pets/x.jpg"], "zerar as rações não apaga os pets");
  const ruim = await post({ cliente: "../x", produtos: ["a"] });
  assert.equal(ruim.status, 400);
});

test("gerar: velocidade da voz vai ao GitHub e valor estranho vira normal", async (t) => {
  const env = fakeEnv();
  const enviados = [];
  t.mock.method(globalThis, "fetch", async (url, init) => { enviados.push(JSON.parse(init.body)); return new Response(null, { status: 204 }); });
  const gerar = velocidade => call(handleReelsEditorMaster, env, "/api/master/reels-editor/gerar", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ modelo: "notes-reveal", velocidade }) });
  await gerar("1.2");
  await gerar("9; rm -rf");
  await gerar(undefined);
  assert.deepEqual(enviados.map(e => e.client_payload.voz_velocidade), ["1.2", "1", "1"]);
});

test("equipamentos da obra: aceita arte pronta do painel do cliente e recusa caminho estranho", () => {
  const m = modeloPorId("equipamentos-da-obra");
  assert.ok(m);
  const ok = montarCampos(m, { equipamento1: "/media/posts/giltec-locacoes/upload-feed-cbe7747a-e9ef-46d7-bb0e-6ff1333002d6/imagem.jpg" }, BASE);
  assert.equal(ok.equipamento1, BASE + "/media/posts/giltec-locacoes/upload-feed-cbe7747a-e9ef-46d7-bb0e-6ff1333002d6/imagem.jpg");
  assert.throws(() => montarCampos(m, { equipamento1: "/media/posts/giltec-locacoes/../segredo.jpg" }, BASE));
  assert.throws(() => montarCampos(m, { equipamento1: "/media/clients/x/logo.png" }, BASE));
});

test("vitrine nova (24/12/2026): pergunta da abertura no catálogo e sons nos cortes ligados na montagem", () => {
  const v = modeloPorId("vitrine-da-linha");
  assert.ok(v.campos.some(c => c.id === "gancho"), "campo da pergunta");
  assert.equal(montarCampos(v, {}, BASE).gancho, "Qual é a do seu pet?");
  const ler = f => fs.readFileSync(new URL("../../" + f, import.meta.url), "utf8");
  const sons = ler("scripts/video/modelos-hyperframes/sons.py");
  for (const id of ["vitrine-da-linha", "ingredientes-da-racao", "foto-viva-3d"]) {
    const html = ler(`scripts/video/modelos-hyperframes/${id}/${id}.html`);
    assert.match(html, /window\.__sons\s*=/, id);
    for (const [, tipo] of html.matchAll(/, "(vento|batida|toque|subida|brilho)", /g)) assert.ok(sons.includes(`tipo == "${tipo}"`), tipo);
  }
  assert.match(ler(".github/workflows/reels-editor-render.yml"), /sons\.py \/tmp\/reel\.mp4\.sons\.json/);
});

test("banco: arquivo que o Rodrigo mandou tirar nunca volta (nem com outro nome)", () => {
  const raiz = new URL("../../public/", import.meta.url);
  const { arquivos } = JSON.parse(fs.readFileSync(new URL("../../scripts/banco-imagens/retirados.json", import.meta.url), "utf8"));
  const idx = JSON.parse(fs.readFileSync(new URL("banco/indice.json", raiz), "utf8")).imagens;
  const barrados = new Set(arquivos.map(a => a.sha256));
  for (const a of arquivos) {
    assert.ok(!idx.some(b => b.arquivo === a.arquivo), a.arquivo + ": " + a.motivo);
    assert.ok(!fs.existsSync(new URL("." + a.arquivo, raiz)), a.arquivo);
  }
  for (const b of idx.filter(x => x.arquivo.startsWith("/banco/pets/"))) {
    const h = createHash("sha256").update(fs.readFileSync(new URL("." + b.arquivo, raiz))).digest("hex");
    assert.ok(!barrados.has(h), b.arquivo + " é uma cópia de um arquivo retirado");
  }
});

test("vitrine: reconhece o cenário com chão também pelo nome que o renderizador dá aos quadros", () => {
  const html = fs.readFileSync(new URL("../../scripts/video/modelos-hyperframes/vitrine-da-linha/vitrine-da-linha.html", import.meta.url), "utf8");
  const re = new RegExp(html.match(/temChao = src => \/(.+)\/\.test\(src\)/)[1]);
  for (const ok of ["file:///tmp/vid-pet1-golden-retriever-fundo-ab12/f0001.jpg", "/banco/pets/videos/pug-fundo.mp4", "file:///tmp/vid-pet2-pug-filhote-abertura-x/f0001.jpg", "/banco/pets/racas/pug-sentado.jpg"]) assert.ok(re.test(ok), ok);
  assert.ok(!re.test("file:///tmp/vid-pet1-golden-abertura-ab12/f0001.jpg"), "close de abertura não tem chão");
});

test("histórias com cenas reais: lista fechada, fala com as linhas certas e só para a Flow Arts", async () => {
  const m = modeloPorId("historias-reais");
  assert.deepEqual(m.soPara, ["flowarts", "geral"]);
  assert.equal(Object.keys(m.historias).length, 6);
  assert.deepEqual(m.campos[0].opcoes.map(o => o.id), Object.keys(m.historias));
  const campos = montarCampos(m, { historia: "domingo", ramo: "qualquer" }, BASE);
  assert.equal(campos.historia, "domingo");
  assert.equal(campos.ramo, "geral");
  const fala = m.historias.domingo.linhas.join("\n");
  assert.equal(conferirHistoria(m, campos, fala), "");
  assert.match(conferirHistoria(m, campos, "Uma linha só"), /12 linhas/);
  assert.match(conferirHistoria(m, campos, ""), /narração/);
  assert.equal(conferirHistoria(modeloPorId("nexus-em-movimento"), {}, ""), "");
  const env = fakeEnv();
  const r = await call(handleReelsEditorMaster, env, "/api/master/reels-editor/gerar", { method: "POST",
    headers: { "content-type": "application/json" }, body: JSON.stringify({ modelo: m.id, campos: { historia: "noite" }, vozTexto: "Oi", vozMs: "ms:pt-BR-ThalitaMultilingualNeural" }) });
  assert.equal(r.status, 400);
});

test("Flow Arts/Nexus só vê o modelo Histórias com cenas reais (pedido do Rodrigo, 01/01/2027)", () => {
  const c = JSON.parse(fs.readFileSync(new URL("../../public/reels-clientes.json", import.meta.url), "utf8")).clientes.find(x => x.id === "flowarts");
  assert.deepEqual(c.modelosLiberados, ["historias-reais"]);
  assert.ok(modeloPorId("historias-reais"));
});

test("banco de pessoas: toda cena tem foto, papel e endereço certo; elenco estranho é recusado", () => {
  const raiz = new URL("../../public/banco/pessoas/", import.meta.url);
  const cenas = JSON.parse(fs.readFileSync(new URL("indice.json", raiz), "utf8")).cenas;
  assert.ok(cenas.length >= 150);
  assert.equal(new Set(cenas.map(c => c.id)).size, cenas.length);
  for (const c of cenas) {
    assert.ok(fs.existsSync(new URL(c.id + ".jpg", raiz)), c.id);
    if (c.url) assert.match(c.url, /^\d+\/[\w-]+$/);
  }
  const m = modeloPorId("historias-reais");
  const nos = (papel, ramo) => cenas.filter(c => c.papel === papel && (!ramo || c.ramo === ramo)).length;
  for (const h of Object.values(m.historias)) {
    for (const v of h.versoes) assert.equal(v.length, h.linhas.length);
    assert.equal(h.versoes.length, 2);
    for (const [papel, n] of Object.entries(h.elenco)) assert.ok(nos(papel) >= n, papel);
  }
  assert.equal(montarCampos(m, { elenco: "noite:7815128;dono:5404975,7423912" }, BASE).elenco, "noite:7815128;dono:5404975,7423912");
  assert.equal(montarCampos(m, { elenco: "noite:../../x" }, BASE).elenco, "");
});
