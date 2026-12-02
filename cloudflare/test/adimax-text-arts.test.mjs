import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { matchCatalogProduct, readArtProduct, productCaption, adimaxCaption, seasonFor, displayName } from "../src/packshot.js";
import { parseAgenda, planLibrary } from "../src/art-library.js";
import { recaptionTextArts } from "../src/text-art-captions.js";
import { TEXT_FIRST_CLIENTS } from "../src/client-uploads.js";

const catalog = JSON.parse(fs.readFileSync(new URL("../../public/catalogo/catalogo.json", import.meta.url), "utf8"));

test("02/12: nome lido na arte acha o produto certo do catálogo Adimax", () => {
  assert.match(matchCatalogProduct(catalog, "adimax", "Fórmula Natural Life Gatos Filhotes").nome, /LIFE Gatos Filhotes/);
  assert.match(matchCatalogProduct(catalog, "adimax", "Origens Select Cães Sênior Portes Mini e Pequeno").nome, /ORIGENS SELECT Cães Sênior/);
  assert.match(matchCatalogProduct(catalog, "adimax", "MAGNUS CAT Gatos Adultos Castrados").nome, /MAGNUS CAT Gatos Adultos Castrados/);
  assert.equal(matchCatalogProduct(catalog, "adimax", "bom apetite"), null);
  assert.equal(matchCatalogProduct(catalog, "adimax", "Qualidy Cães Adultos"), null);
});

test("02/12: sem produto único no catálogo, usa o nome escrito na arte; Qualidy nunca", async () => {
  const env = { ASSETS: { fetch: async () => ({ ok: true, json: async () => catalog }) } };
  const ask = text => async () => text;
  const r = await readArtProduct(env, { marca: "adimax", bytes: new Uint8Array(1), askVision: ask("Magnus Premium Todo Dia") });
  assert.equal(r.produto.nome, "Magnus Premium Todo Dia");
  assert.equal((await readArtProduct(env, { marca: "adimax", bytes: new Uint8Array(1), askVision: ask("Qualidy Cães") })).produto, null);
  assert.equal((await readArtProduct(env, { marca: "adimax", bytes: new Uint8Array(1), askVision: ask("FELIZ NATAL") })).produto, null);
});

test("02/12: legenda Adimax fala só do produto, com Natal até 25/12 e Ano Novo de 26 a 31/12", () => {
  assert.equal(seasonFor(new Date("2026-12-25T23:00:00Z")), "natal"); // 20h de 25/12 em Brasília
  assert.equal(seasonFor(new Date("2026-12-26T12:00:00Z")), "ano-novo");
  assert.equal(seasonFor(new Date("2027-01-05T12:00:00Z")), "");
  const p = matchCatalogProduct(catalog, "adimax", "Fórmula Natural Life Gatos Filhotes");
  const natal = adimaxCaption(p, new Date("2026-12-05T12:00:00Z"));
  assert.match(natal, /^🎄 Fórmula Natural Life Gatos Filhotes/);
  assert.match(natal, /quem tem gato vai passar na sua loja/, "fala com o lojista, não com o tutor");
  assert.match(natal, /#Natal/);
  assert.match(natal, /WhatsApp: link no perfil/);
  assert.match(natal, /representante Adimax/);
  assert.doesNotMatch(natal, /Origens|Magnus|Qualidy|R\$/);
  const ano = adimaxCaption(p, new Date("2026-12-28T12:00:00Z"));
  assert.match(ano, /Comece 2027/);
  assert.match(ano, /#AnoNovo/);
  assert.doesNotMatch(productCaption("adimax", null, new Date("2026-12-05T12:00:00Z")), /Fresh Meat|Select|Magnus Cat|Todo Dia|Filhotes|Adultos/, "sem produto lido não cita produto nenhum");
  assert.equal(displayName("FÓRMULA NATURAL FRESH MEAT 20 505G Cães Filhotes Portes Mini e Pequeno Sabor Frango, Mandi"), "Fórmula Natural Fresh Meat Cães Filhotes Portes Mini e Pequeno Sabor Frango");
});

test("02/12: Adimax é cliente de arte com texto (só a logo, sem moldura e sem embalagem)", () => {
  assert.ok(TEXT_FIRST_CLIENTS.has("adimax-eduardo-soares"));
  const src = fs.readFileSync(new URL("../src/client-uploads.js", import.meta.url), "utf8");
  assert.match(src, /cleanPhoto && !textFirst \? false/);
  assert.match(src, /cleanPhoto && !textFirst && PHOTO_CAMPAIGNS/);
});

test("02/12: Biblioteca — arte com dia e hora escolhidos vai exatamente ali", () => {
  const agenda = parseAgenda(JSON.stringify([{ date: "2026-12-10", time: "09:00", type: "post" }, null, { date: "2026-12-10", time: "19:00", type: "story" }, { date: "x", time: "9" }]));
  assert.deepEqual(agenda, [{ day: "2026-12-10", time: "09:00", type: "post" }, null, { day: "2026-12-10", time: "19:00", type: "story" }, null]);
  const items = [
    { id: "a", status: "livre", format: "feed", fixed: agenda[0], single: true },
    { id: "b", status: "livre", format: "feed", batch: "B", order: 0, at: "1" },
    { id: "s", status: "livre", format: "story", fixed: agenda[2], single: true }
  ];
  const plan = planLibrary(items, { feed: [{ day: "2026-12-11", time: "12:00", iso: "z" }], story: [] });
  assert.deepEqual(plan.map(p => p.type + ":" + p.items[0].id + "@" + p.day + " " + p.time),
    ["post:a@2026-12-10 09:00", "story:s@2026-12-10 19:00", "post:b@2026-12-11 12:00"]);
  assert.equal(plan[0].iso, "2026-12-10T12:00:00.000Z");
});

test("02/12: refazer legendas — lê o produto de cada arte e troca só posts que não saíram", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE post_ledger(id TEXT PRIMARY KEY, client_id TEXT, scheduled_for TEXT, status TEXT, media_id TEXT, caption TEXT, payload_json TEXT, updated_at TEXT)");
  const add = (id, when, fmt, status = "ready", media = "") => db.prepare("INSERT INTO post_ledger VALUES(?,?,?,?,?,?,?,?)")
    .run(id, "adimax-eduardo-soares", when, status, media, "velha", JSON.stringify({ imageUrl: "https://n/media/posts/x/" + id + ".jpg", creativeFeatures: { requestedFormat: fmt } }), "");
  add("p1", "2026-12-05T12:00:00.000Z", "post");
  add("p2", "2026-12-27T12:00:00.000Z", "post");
  add("s1", "2026-12-05T20:00:00.000Z", "story");
  add("pub", "2026-12-04T12:00:00.000Z", "post", "published", "123");
  const DB = { prepare(sql) { const wrap = args => {
    const p = Object.fromEntries(args.map((v, i) => ["?" + (i + 1), v ?? null]));
    return { all: async () => ({ results: db.prepare(sql).all(p) }), run: async () => ({ meta: { changes: Number(db.prepare(sql).run(p).changes) } }) };
  }; return { bind: (...a) => wrap(a) }; } };
  const MEDIA = { get: async key => ({ arrayBuffer: async () => new TextEncoder().encode(key).buffer }) };
  const lido = { "posts/x/p1.jpg": "Fórmula Natural Life Gatos Filhotes", "posts/x/p2.jpg": "Origens Select Cães Sênior Portes Mini e Pequeno" };
  const read = async bytes => {
    const text = lido[new TextDecoder().decode(bytes)];
    return { lido: text, produto: matchCatalogProduct(catalog, "adimax", text) };
  };
  const out = await recaptionTextArts({ DB, MEDIA }, { id: "adimax-eduardo-soares", name: "Adimax" }, { from: "2026-12-03T00:00:00Z", to: "2026-12-31T00:00:00Z" }, { read });
  assert.equal(out.changed, 2);
  const cap = id => db.prepare("SELECT caption FROM post_ledger WHERE id=?").get(id).caption;
  assert.match(cap("p1"), /Life Gatos Filhotes[\s\S]*#Natal/);
  assert.match(cap("p2"), /Origens Select Cães Sênior[\s\S]*#AnoNovo/);
  assert.equal(cap("s1"), "velha");
  assert.equal(cap("pub"), "velha");
});

test("02/12: tela da Biblioteca tem dia e hora por arte, pacote e 'já tem texto'", () => {
  const js = fs.readFileSync(new URL("../../public/biblioteca.js", import.meta.url), "utf8");
  assert.match(js, /agenda/);
  assert.match(js, /jaTemTexto/);
  assert.match(js, /data-fila-data/);
});
