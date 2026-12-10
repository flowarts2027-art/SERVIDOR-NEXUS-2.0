import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { handleReelsEditorMaster, handleReelsEditorCallback, montarCampos, modeloPorId, jobsView } from "../src/reels-editor.js";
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

test("catálogo: 5 modelos em pé, todos com rótulos e padrões em português", () => {
  assert.equal(REELS_MODELOS.length, 5);
  for (const m of REELS_MODELOS) {
    assert.equal(m.altura, 1920);
    assert.ok(m.campos.length > 0);
    for (const c of m.campos) {
      assert.ok(c.rotulo);
      if (c.tipo === "texto") assert.ok(c.padrao && c.max >= 40);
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
