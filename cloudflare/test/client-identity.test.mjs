import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import {
  brandBadge, cleanButtonWord, cleanColors, contrast, effectiveBrand, MASTER_GREEN, masterBrandBadges, PANEL_THEMES, readableColor, saveBrand, textOn, updateBrandFile
} from "../src/client-identity.js";
import { cleanTitle, writeArtTitle } from "../src/art-title.js";
import { finishComposedArt, runPostWatcher } from "../src/post-watcher.js";
import { clientGroup } from "../src/clients.js";

const NOW = new Date("2026-11-06T12:00:00.000Z");
const COLORS = { primary: "#102030", accent: "#ffc20e", text: "#ffee00" };

function jpeg(width, height) {
  const b = new Uint8Array(32);
  b.set([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, height >> 8, height & 255, width >> 8, width & 255]);
  return b;
}

function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE clients(id TEXT PRIMARY KEY,name TEXT,niche TEXT,instagram TEXT,status TEXT,config_json TEXT,created_at TEXT,updated_at TEXT);
    CREATE TABLE post_ledger(id TEXT PRIMARY KEY,client_id TEXT,scheduled_for TEXT,status TEXT,approval_status TEXT,error TEXT,caption TEXT,payload_json TEXT,updated_at TEXT);
    CREATE TABLE nexus_state(namespace TEXT,item_key TEXT,client_id TEXT DEFAULT '',value_json TEXT,updated_at TEXT,PRIMARY KEY(namespace,item_key,client_id));
  `);
  const prepare = sql => {
    const statement = db.prepare(sql.replace(/\?(\d+)/g, "?"));
    const order = [...sql.matchAll(/\?(\d+)/g)].map(match => Number(match[1]) - 1);
    let args = [];
    const values = () => order.map(index => args[index]);
    return {
      bind(...input) { args = input; return this; },
      async first() { return statement.get(...values()) || null; },
      async all() { return { results: statement.all(...values()) }; },
      async run() { return { meta: { changes: Number(statement.run(...values()).changes) } }; }
    };
  };
  const stored = new Map();
  return { db, stored, env: {
    PUBLIC_BASE_URL: "https://x.test",
    DB: { prepare },
    MEDIA: { put: async (key, body) => { stored.set(key, body); }, get: async () => null }
  } };
}
const addClient = (db, id, config = {}) => db.prepare("INSERT INTO clients VALUES(?,?,'Moda','@x','online',?,'','')").run(id, id, JSON.stringify(config));
function brandForm(target, extra = {}) {
  const form = new FormData();
  form.set("target", target);
  for (const [key, value] of Object.entries({ ...COLORS, buttonWord: "quero", ...extra })) form.set(key, value);
  return form;
}
const ok = async () => new Response("{}", { status: 200 });

test("cor clara demais escurece até dar para ler", () => {
  assert.ok(contrast(readableColor("#ffee00"), "#ffffff") >= 4.5);
  assert.equal(readableColor("#000000"), "#000000");
});

test("botão escolhe preto ou branco, o que ler melhor", () => {
  assert.equal(textOn("#102030"), "#ffffff");
  assert.equal(textOn("#ffc20e"), "#000000");
});

test("cores ruins são recusadas, e a cor do texto vira legível", () => {
  assert.throws(() => cleanColors({ primary: "azul", accent: "#000000", text: "#000000" }), /brand_color/);
  assert.ok(contrast(cleanColors(COLORS).text, "#ffffff") >= 4.5);
});

test("palavra do botão: uma palavra só, em maiúsculas", () => {
  assert.equal(cleanButtonWord(" quero "), "QUERO");
  assert.equal(cleanButtonWord(""), "");
  assert.throws(() => cleanButtonWord("duas palavras"), /brand_word/);
});

test("salvar marca do cliente: logo, cores, palavra e resposta automática, sem mudar o resto", async () => {
  const { db, env, stored } = setup();
  env.GITHUB_ACTIONS_TOKEN = "t";
  addClient(db, "adimax", { theme: "green-black" });
  const form = brandForm("adimax");
  form.set("logo", new File([new Uint8Array([1])], "logo.png", { type: "image/png" }));
  const out = await saveBrand(env, form, NOW, ok);
  assert.equal(out.ficha, "atualizada");
  const config = JSON.parse(db.prepare("SELECT config_json AS c FROM clients").get().c);
  assert.equal(config.theme, "green-black");
  assert.equal(config.brand.buttonWord, "QUERO");
  assert.match(config.brand.logoUrl, /\/media\/branding\/adimax\/logo-/);
  assert.equal(stored.size, 1);
  const auto = JSON.parse(db.prepare("SELECT value_json AS v FROM nexus_state WHERE item_key='config'").get().v);
  assert.ok(auto.keywords.map(word => word.toUpperCase()).includes("QUERO"));
});

test("logo escura: vale o que o navegador mediu, e salvar sem logo nova mantém", async () => {
  const { db, env } = setup();
  addClient(db, "a");
  const form = brandForm("a", { logoDark: "1" });
  form.set("logo", new File([new Uint8Array([1])], "logo.png", { type: "image/png" }));
  assert.equal((await saveBrand(env, form, NOW, ok)).brand.logoDark, true);
  assert.equal((await saveBrand(env, brandForm("a"), NOW, ok)).brand.logoDark, true);
  const light = brandForm("a", { logoDark: "0" });
  light.set("logo", new File([new Uint8Array([1])], "logo.png", { type: "image/png" }));
  assert.equal((await saveBrand(env, light, NOW, ok)).brand.logoDark, false);
});

test("salvar de novo sem logo mantém a logo anterior", async () => {
  const { db, env } = setup();
  addClient(db, "a", { brand: { logoKey: "k", logoUrl: "u", colors: COLORS, buttonWord: "TABELA" } });
  const out = await saveBrand(env, brandForm("a", { buttonWord: "" }), NOW, ok);
  assert.equal(out.brand.logoUrl, "u");
  assert.equal(out.brand.buttonWord, "TABELA");
});

test("logo em formato errado é recusada", async () => {
  const { db, env } = setup();
  addClient(db, "a");
  const form = brandForm("a");
  form.set("logo", new File([new Uint8Array([1])], "logo.svg", { type: "image/svg+xml" }));
  await assert.rejects(saveBrand(env, form, NOW, ok), /brand_logo_type/);
});

test("painel do grupo usa a marca do grupo, a não ser que tenha marca própria", async () => {
  const { db, env } = setup();
  addClient(db, "giltec");
  addClient(db, "giltec-locacoes");
  await saveBrand(env, brandForm("grupo:giltec"), NOW, ok);
  const sheila = { id: "giltec-locacoes", config: { group: { id: "giltec", vendor: "Sheila" } } };
  assert.equal((await effectiveBrand(env, sheila)).buttonWord, "QUERO");
  const own = { id: "giltec-locacoes", config: { group: { id: "giltec", vendor: "Sheila" }, brand: { colors: COLORS, buttonWord: "OBRA" } } };
  assert.equal((await effectiveBrand(env, own)).buttonWord, "OBRA");
  assert.equal(await effectiveBrand(env, { id: "solto", config: {} }), null);
});

test("Sheila entra no grupo pelo campo Grupo e NÃO fica pausada; só a GILTEC da Rose (18/11/2026)", async () => {
  assert.equal(clientGroup({ id: "giltec-locacoes", config: { group: { id: "giltec", vendor: "Sheila" } } }).id, "giltec");
  const wrangler = await readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8");
  assert.match(wrangler, /"NEXUS_PAUSED_CLIENTS": "giltec"/);
});

test("ficha do GitHub: sem token avisa; erro não apaga a marca", async () => {
  assert.equal(await updateBrandFile({}, "a", { colors: COLORS }), "sem_token");
  const env = { GITHUB_ACTIONS_TOKEN: "t" };
  const calls = [];
  const fetcher = async (url, options = {}) => { calls.push([url, options.method]); return new Response("{}", { status: options.method === "PUT" ? 403 : 404 }); };
  assert.equal(await updateBrandFile(env, "a", { colors: COLORS, updatedAt: "x" }, fetcher), "erro_403");
  assert.match(calls[1][0], /docs\/nexus-memory\/clientes\/a\/marca\.json/);
});

test("título: 3 linhas curtas, sem número, sem preço", () => {
  assert.deepEqual(cleanTitle("Ração boa\npara o seu\ncão feliz"), ["Ração boa", "para o seu", "cão feliz"]);
  assert.deepEqual(cleanTitle('1. "Ração boa"\n2. para o seu\n3. cão feliz'), ["Ração boa", "para o seu", "cão feliz"]);
  assert.throws(() => cleanTitle("uma linha só"), /title_invalid/);
  assert.throws(() => cleanTitle("Só R$ 10\ncomprando\nhoje"), /title_invalid/);
  assert.throws(() => cleanTitle("50% off\nnesta\nsemana"), /title_invalid/);
});

test("título lê a ficha do cliente", async () => {
  let prompt = "";
  const env = { AI: { run: async (_, input) => { prompt = input.messages[0].content; return { response: "Moda boa\npara você\ntodo dia" }; } } };
  const title = await writeArtTitle(env, { id: "adimax", name: "Adimax", niche: "Ração", config: { agentProfile: { services: "Ração Adimax Premium" } } });
  assert.equal(title.length, 3);
  assert.match(prompt, /Ração Adimax Premium/);
});

const watcherDeps = extra => ({
  loadFrames: async () => null,
  brand: async () => ({ buttonWord: "QUERO", logoUrl: "https://x.test/media/branding/a/l.png", colors: { accent: "#ffc20e", onAccent: "#000000" } }),
  image: async () => ({ bytes: jpeg(1024, 1280) }),
  hasText: async () => false,
  zonesBlocked: async () => false,
  title: async () => ["a", "b", "c"],
  library: async () => null,
  campaignArt: async () => null,
  caption: async () => "Legenda",
  send: async () => {},
  ...extra
});
const addPost = (db, payload = {}) => db.prepare("INSERT INTO post_ledger VALUES('p','loja-nova','2026-11-06T14:00:00.000Z','ready','pending','media_generation_required','Legenda',?,'')").run(JSON.stringify(payload));

test("cliente novo com marca recebe imagem do vigia, sem depender da lista do deploy", async () => {
  const { db, env } = setup();
  env.GITHUB_ACTIONS_TOKEN = "t";
  addClient(db, "loja-nova", { agentCore: { aiImages: true } });
  addPost(db);
  const sent = [];
  const out = await runPostWatcher(env, NOW, watcherDeps({ fetch: async (url, options) => { sent.push(JSON.parse(options.body)); return new Response(null, { status: 204 }); } }));
  assert.deepEqual(out, { id: "p", replaced: false, pending: true });
  assert.equal(sent[0].event_type, "art-compose");
  assert.equal(sent[0].client_payload.button, "COMENTE QUERO");
  assert.deepEqual(sent[0].client_payload.title, ["a", "b", "c"]);

  // Rodada seguinte: espera a montagem voltar, sem pedir de novo.
  await runPostWatcher(env, new Date(NOW.getTime() + 5 * 60000), watcherDeps({ fetch: async () => assert.fail("não pode pedir de novo") }));

  const token = sent[0].client_payload.callback_token;
  assert.equal((await finishComposedArt(env, "p", "errada", jpeg(1080, 1350), NOW, watcherDeps())).status, 403);
  assert.equal((await finishComposedArt(env, "p", token, jpeg(1080, 1920), NOW, watcherDeps())).status, 400);
  assert.equal((await finishComposedArt(env, "p", token, jpeg(1080, 1350), NOW, watcherDeps())).status, 200);
  const row = db.prepare("SELECT * FROM post_ledger").get();
  const payload = JSON.parse(row.payload_json);
  assert.equal(row.status, "scheduled");
  assert.equal(row.approval_status, "pending");  // 12/12/2026: substituta espera o cliente aprovar
  assert.equal(payload.autoReplaced.source, "cloudflare-workers-ai");
  assert.equal(payload.autoReplacePending, undefined);
  assert.equal((await finishComposedArt(env, "p", token, jpeg(1080, 1350), NOW, watcherDeps())).status, 403);
});

test("sem token do GitHub, cai na arte do cliente", async () => {
  const { db, env } = setup();
  addClient(db, "loja-nova", { agentCore: { aiImages: true } });
  addPost(db);
  const out = await runPostWatcher(env, NOW, watcherDeps({ library: async () => "https://x.test/media/lib.jpg" }));
  assert.equal(out.source, "biblioteca-do-cliente");
});

test("as rotas de marca exigem login, e a volta da arte usa senha de uso único", async () => {
  const index = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
  assert.match(index.match(/\/api\/master\/brand"[\s\S]*?handleBrand/)?.[0] || "", /resolveMasterSession[\s\S]*unauthorized/);
  assert.match(index, /x-nexus-callback/);
});

// Lista do Master (16/11/2026): logo e cores lidas na hora do mesmo cadastro do painel do cliente.
test("lista do Master mostra a marca do cliente, a do grupo, ou o verde do Master", async () => {
  const { db, env } = setup();
  addClient(db, "giltec");
  addClient(db, "giltec-locacoes");
  addClient(db, "adimax", {});
  addClient(db, "demo-cafe", {});
  await saveBrand(env, brandForm("grupo:giltec", { logo: new File([jpeg(10, 10)], "g.jpg", { type: "image/jpeg" }) }), NOW, ok);
  await saveBrand(env, brandForm("adimax", { primary: "#e2a107", accent: "#102030" }), NOW, ok);
  const clients = [
    { id: "adimax", config: JSON.parse(db.prepare("SELECT config_json FROM clients WHERE id='adimax'").get().config_json) },
    { id: "giltec-locacoes", config: { group: { id: "giltec", vendor: "Sheila" } } },
    { id: "demo-cafe", config: {} }
  ];
  const badges = await masterBrandBadges(env, clients);
  assert.equal(badges.adimax.primary, "#e2a107");
  assert.equal(badges.adimax.accent, "#102030");
  assert.equal(badges.adimax.onPrimary, textOn("#e2a107"));
  assert.match(badges["giltec-locacoes"].logoUrl, /^https:\/\/x\.test\/media\/branding\/grupo-giltec\//);
  assert.equal(badges["giltec-locacoes"].primary, COLORS.primary);
  assert.deepEqual(badges["demo-cafe"], { logoUrl: "", logoDark: false, primary: MASTER_GREEN, accent: MASTER_GREEN, onPrimary: textOn(MASTER_GREEN) });
});

test("Master não guarda cópia: mudou a cor no Editar cliente, a lista muda junto", async () => {
  const { db, env } = setup();
  addClient(db, "maskara", {});
  const read = async () => (await masterBrandBadges(env, [{ id: "maskara", config: JSON.parse(db.prepare("SELECT config_json FROM clients WHERE id='maskara'").get().config_json) }])).maskara;
  assert.equal((await read()).primary, MASTER_GREEN);
  await saveBrand(env, brandForm("maskara", { primary: "#aa0044" }), NOW, ok);
  assert.equal((await read()).primary, "#aa0044");
  await saveBrand(env, brandForm("maskara", { primary: "#0044aa" }), NOW, ok);
  assert.equal((await read()).primary, "#0044aa");
  assert.equal(brandBadge({ colors: { primary: "ruim" } }).primary, MASTER_GREEN);
});

test("lista do Master: logo pequena com o nome embaixo, faixa de cor, e grupos com marca", async () => {
  const app = await readFile(new URL("../../public/app.js", import.meta.url), "utf8");
  assert.match(app, /brandMark\(client\.brand, client\.name\)}<strong>\$\{escapeHtml\(client\.name\)\}<\/strong>/);
  assert.match(app, /brandStripe\(client\.brand\)/);
  assert.match(app, /brandMark\(group\.brand,group\.name\)/);
  assert.doesNotMatch(app, /localStorage[^\n]*brand/i);
  const css = await readFile(new URL("../../public/styles.css", import.meta.url), "utf8");
  assert.match(css, /table\.client-sheet thead\{display:none\}/);
});

test("sem logo no Editar cliente, o Master usa a mesma logo fixa do painel (GILTEC Rose e Neto iguais)", async () => {
  const { env } = setup();
  const badges = await masterBrandBadges(env, [
    { id: "giltec", config: {} },
    { id: "giltec-neto", config: { group: { id: "giltec", vendor: "Neto" } } },
    { id: "quatree-dog", config: {} },
    { id: "daniela-martins", config: {} }
  ]);
  assert.equal(badges.giltec.logoUrl, "/brand/giltec-logo.png");
  assert.deepEqual(badges["giltec-neto"], badges.giltec);
  assert.equal(badges["quatree-dog"].logoUrl, "/brand/quatree-logo.png");
  assert.equal(badges["daniela-martins"].primary, "#746E44");
  // Logo salva no Editar cliente ganha da fixa.
  assert.equal(brandBadge({ logoUrl: "https://x.test/media/nova.png", colors: COLORS }, "giltec").logoUrl, "https://x.test/media/nova.png");
});

test("a logo fixa do Master é a mesma do painel do cliente (CLIENT_THEMES)", async () => {
  const lite = await readFile(new URL("../../public/client-lite.js", import.meta.url), "utf8");
  const block = lite.slice(lite.indexOf("const CLIENT_THEMES = {"), lite.indexOf("let defaultBrandHtml"));
  const panel = Object.fromEntries([...block.matchAll(/"?([a-z-]+)"?:\s*\{[^}]*?logo:\s*"([^"]+)"[^}]*?themeColor:\s*"([^"]+)"/g)].map(m => [m[1], { logo: m[2], color: m[3] }]));
  assert.deepEqual(JSON.parse(JSON.stringify(PANEL_THEMES)), panel);
});

test("menu na cor pura: amarelo fica amarelo, letras do menu pretas; títulos usam a versão escurecida", async () => {
  const { cleanColors } = await import("../src/client-identity.js");
  const c = cleanColors({ primary: "#1c283a", accent: "#ffc20e", text: "#ffc20e" });
  assert.equal(c.menu, "#ffc20e");
  assert.equal(c.onMenu, "#000000");
  assert.notEqual(c.text, "#ffc20e", "texto em fundo branco continua escurecido");
});
