// Correções de 01/01/2027: logo em canto liso, legenda escrita à mão, alcance sem zero falso, nichos e avisos.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { DatabaseSync } from "node:sqlite";
import { isFlatPng, pngLuma } from "../src/flat-area.js";
import { captionNiche, isReadyCaption, readyCaption } from "../src/caption-templates.js";
import { summarizeSnapshot } from "../src/insights.js";
import { stampLogo } from "../src/art-frame.js";

// PNG de verdade, com o filtro de linha escolhido.
function png(w, h, paint, filter = 0) {
  const line = w * 3, px = Buffer.alloc(line * h), raw = Buffer.alloc((line + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px.set(paint(x, y), y * line + x * 3);
  const paeth = (a, b, c) => { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };
  for (let y = 0; y < h; y++) {
    raw[y * (line + 1)] = filter;
    for (let x = 0; x < line; x++) {
      const a = x >= 3 ? px[y * line + x - 3] : 0, b = y ? px[(y - 1) * line + x] : 0, c = x >= 3 && y ? px[(y - 1) * line + x - 3] : 0;
      raw[y * (line + 1) + 1 + x] = px[y * line + x] - [0, a, b, (a + b) >> 1, paeth(a, b, c)][filter];
    }
  }
  const chunk = (name, body) => { const out = Buffer.alloc(body.length + 12); out.writeUInt32BE(body.length); out.write(name, 4, "latin1"); body.copy(out, 8); return out; };
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head.set([8, 2, 0, 0, 0], 8);
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
}
const gradient = (x, y) => [250, 180 + Math.floor(y / 4), x % 2];
const small = (x, y) => (y > 50 && y < 60 && x > 40 && x < 100 && x % 4 < 2 ? [30, 30, 30] : gradient(x, y));

test("canto: degradê é liso e texto miúdo não é, em todos os filtros do PNG", async () => {
  for (const filter of [0, 1, 2, 3, 4]) {
    assert.equal(await isFlatPng(png(200, 120, gradient, filter)), true, "liso, filtro " + filter);
    assert.equal(await isFlatPng(png(200, 120, small, filter)), false, "texto, filtro " + filter);
  }
  assert.equal(await pngLuma(new Uint8Array([1, 2, 3])), null);
  assert.equal(await isFlatPng(new Uint8Array(60)), false, "na dúvida, quem decide é a IA");
});

function logoEnv(corner) {
  const draws = [];
  const chain = () => { const api = { transform: () => api, draw: (_, at) => { draws.push(at); return api; },
    output: async o => ({ response: () => new Response(o.format === "image/png" ? corner : new Uint8Array([1])) }) }; return api; };
  return { draws, AI: { run: async () => ({ response: "SIM" }) }, MEDIA: { get: async () => ({ body: new Uint8Array([1]) }) },
    IMAGES: { info: async () => ({ width: 1080, height: 1350 }), input: chain } };
}
test("logo: canto liso recebe a logo mesmo com a IA dizendo ocupado; com texto, continua protegido", async () => {
  const free = logoEnv(png(200, 120, gradient));
  await stampLogo(free, new Uint8Array([1]), "logo.png");
  assert.equal(free.draws.length, 1);
  await assert.rejects(stampLogo(logoEnv(png(200, 120, small)), new Uint8Array([1]), "logo.png"), /no_free_corner/);
});

test("legenda: a pronta do nicho é automática; a escrita à mão é de quem enviou", () => {
  const client = { id: "adimax-eduardo-soares", name: "Adimax", niche: "Ração" };
  for (let turn = 0; turn < 12; turn++) for (const format of ["post", "reel", "carousel"]) assert.equal(isReadyCaption(client, readyCaption(client, format, turn)), true);
  assert.equal(isReadyCaption(client, "Magnus Todo Dia para cães adultos.\n\nPeça a sua."), false);
});

test("nichos: Maskara, Daniela, Sabor do Campo e Red Pet não caem mais na legenda genérica", () => {
  assert.equal(captionNiche({ id: "m", name: "Maskara", niche: "Despachante bélico" }), "despachante");
  assert.equal(captionNiche({ id: "d", name: "Daniela Martins", niche: "Depilação" }), "depilacao");
  assert.equal(captionNiche({ id: "s", name: "Sabor do Campo", niche: "Empadas" }), "empadas");
  assert.equal(captionNiche({ id: "r", name: "Red Pet", niche: "Outro" }), "lojapet");
  assert.equal(captionNiche({ id: "q", name: "Quatree Pet Food" }), "racao");
  assert.equal(captionNiche({ id: "v", name: "Clínica veterinária Pet Feliz" }), "veterinario");
});

test("alcance: post sem número da Meta fica sem dado, não zero, e a soma continua certa", () => {
  const out = summarizeSnapshot({ items: [{ id: "1", insights: { reach: 40, views: 0 } }, { id: "2", insights: {} }] });
  assert.equal(out.posts[0].reach, 40);
  assert.equal(out.posts[0].views, 0);
  assert.equal(out.posts[1].reach, null);
  assert.equal(out.totals.reach, 40);
});

test("aviso: só entra quem não tem nada marcado até depois de amanhã", async () => {
  const { clientsWithoutPosts } = await import("../src/missing-posts.js");
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE clients(id TEXT PRIMARY KEY,name TEXT,instagram TEXT,niche TEXT,status TEXT,agents_json TEXT,config_json TEXT,created_at TEXT,updated_at TEXT);"
    + "CREATE TABLE post_ledger(id TEXT,client_id TEXT,scheduled_for TEXT,status TEXT,approval_status TEXT,error TEXT,created_at TEXT,payload_json TEXT)");
  for (const id of ["cheio", "vazio", "longe", "parado"]) db.prepare("INSERT INTO clients(id,name,status,config_json,agents_json) VALUES(?,?,?,'{}','[]')").run(id, id, id === "parado" ? "offline" : "online");
  const add = db.prepare("INSERT INTO post_ledger VALUES(?,?,?,'ready','pending','','','{}')");
  add.run("1", "cheio", "2027-01-03T16:13:00.000Z"); add.run("2", "longe", "2027-01-09T16:13:00.000Z");
  const DB = { prepare: sql => { const st = db.prepare(sql); const wrap = args => ({ all: async () => ({ results: st.all(...args) }), first: async () => st.get(...args) || null, run: async () => ({ meta: { changes: st.run(...args).changes } }), bind: (...a) => wrap(a) }); return wrap([]); } };
  const out = await clientsWithoutPosts({ DB }, new Date("2027-01-01T18:00:00Z"));
  assert.deepEqual(out.map(item => item.id).sort(), ["longe", "vazio"]);
});

test("Reels: nenhum texto pronto diz 'mais vendido' nem promete venda", () => {
  for (const file of ["reels.js", "reels-clientes.json"]) assert.doesNotMatch(readFileSync(new URL("../../public/" + file, import.meta.url), "utf8"), /mais vendido|vende sozinha/i);
});

test("envio com texto na arte: legenda escrita à mão fica igual; a automática vira a do produto", async () => {
  const { masterUpload } = await import("../src/master-upload.js");
  const { readdirSync } = await import("node:fs");
  const db = new DatabaseSync(":memory:");
  for (const name of readdirSync(new URL("../migrations/", import.meta.url)).sort()) db.exec(readFileSync(new URL("../migrations/" + name, import.meta.url), "utf8"));
  db.prepare("INSERT INTO clients(id,name,niche,status,config_json) VALUES('adimax-eduardo-soares','Adimax','Ração','online','{}')").run();
  const DB = { prepare(sql) { const wrap = args => {
    const p = Object.fromEntries(args.map((value, i) => ["?" + (i + 1), value ?? null]));
    return { first: async () => db.prepare(sql).get(p) || null, all: async () => ({ results: db.prepare(sql).all(p) }), run: async () => ({ meta: { changes: Number(db.prepare(sql).run(p).changes) } }) };
  }; return { ...wrap([]), bind: (...args) => wrap(args) }; } };
  const env = { ...logoEnv(png(200, 120, gradient)), DB, PUBLIC_BASE_URL: "https://x", MEDIA: { put: async () => {}, get: async () => null } };
  const send = async (time, extra) => {
    const form = new FormData();
    for (const [key, value] of Object.entries({ clientId: "adimax-eduardo-soares", type: "post", when: "date", date: "2027-01-10", time, jaTemTexto: "1", ...extra })) form.set(key, value);
    form.append("images", new File([new Uint8Array([255, 216, 255, 217])], "a.jpg", { type: "image/jpeg" }));
    const out = await masterUpload(env, form, new Date("2027-01-01T13:00:00Z"));
    return db.prepare("SELECT caption FROM post_ledger WHERE id=?").get(out.id).caption;
  };
  const mine = "Magnus Todo Dia para cães de porte grande.\n\nComente QUERO.";
  assert.equal(await send("12:00", { caption: mine }), mine);
  const client = { id: "adimax-eduardo-soares", name: "Adimax", niche: "Ração" };
  assert.equal(isReadyCaption(client, await send("13:00", {})), false, "a pronta do nicho foi trocada pela da marca");
  assert.notEqual(await send("14:00", { caption: mine, legendaAutomatica: "1" }), mine);
});
