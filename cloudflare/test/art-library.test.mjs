// Biblioteca de artes (pedido do Rodrigo, 28/10/2026).
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { imageSize, formatFor, planLibrary, addToLibrary, organizeLibrary, removeQueuedDuplicates, freeSlots, libraryView } from "../src/art-library.js";

function fakeEnv() {
  const db = new DatabaseSync(":memory:");
  for (const name of readdirSync(new URL("../migrations/", import.meta.url)).sort()) db.exec(readFileSync(new URL("../migrations/" + name, import.meta.url), "utf8"));
  const DB = { prepare(sql) { const wrap = args => {
    const parameters = Object.fromEntries(args.map((value, i) => ["?" + (i + 1), value ?? null]));
    return { first: async () => db.prepare(sql).get(parameters) || null,
      all: async () => ({ results: db.prepare(sql).all(parameters) }),
      run: async () => ({ meta: { changes: Number(db.prepare(sql).run(parameters).changes) } }) };
  }; return { ...wrap([]), bind: (...args) => wrap(args) }; } };
  const store = new Map();
  const MEDIA = {
    async put(key, value) { store.set(key, value instanceof Uint8Array ? value : new Uint8Array(await new Response(value).arrayBuffer())); },
    async get(key) { const v = store.get(key); return v ? { arrayBuffer: async () => v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength) } : null; },
    async delete(key) { store.delete(key); }
  };
  db.exec("INSERT OR IGNORE INTO clients(id, name, status) VALUES('cli','Cliente','online')");
  return { DB, MEDIA, db, store };
}

function png(width, height, seed = 0) {
  const b = new Uint8Array(40);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, width);
  new DataView(b.buffer).setUint32(20, height);
  b[39] = seed;
  return b;
}
function jpeg(width, height) {
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, height >> 8, height & 255, width >> 8, width & 255, 3, 0, 0]);
}
const client = { id: "cli", name: "Cliente", config: {} };

test("tamanho e formato: vertical vira story, o resto feed", () => {
  assert.deepEqual(imageSize(png(1080, 1920)), { width: 1080, height: 1920 });
  assert.deepEqual(imageSize(jpeg(1080, 1350)), { width: 1080, height: 1350 });
  assert.equal(formatFor({ width: 1080, height: 1920 }), "story");
  assert.equal(formatFor({ width: 1080, height: 1350 }), "feed");
  assert.equal(formatFor({ width: 1080, height: 1080 }), "feed");
});

test("plano: carrossel às 09h com o lote, posts nos outros horários, stories nos horários de story", () => {
  const items = [
    ...[0, 1, 2].map(i => ({ id: "a" + i, status: "livre", format: "feed", batch: "A", order: i, at: "1" })),
    { id: "b0", status: "livre", format: "feed", batch: "B", order: 0, at: "2" },
    { id: "s0", status: "livre", format: "story", batch: "A", order: 3, at: "1" }
  ];
  const slots = { feed: [{ day: "d", time: "09:00", iso: "1" }, { day: "d", time: "12:00", iso: "2" }], story: [{ day: "d", time: "09:00", iso: "1" }] };
  const plan = planLibrary(items, slots);
  assert.deepEqual(plan.map(p => p.type + ":" + p.items.map(i => i.id).join(",")), ["story:s0", "carousel:a0,a1,a2", "post:b0"]);
});

test("fotos do Gemini (single) nunca viram carrossel e vão como foto limpa", async () => {
  const items = [0, 1, 2].map(i => ({ id: "g" + i, status: "livre", format: "feed", batch: "G", order: i, at: "1", single: true, clean: true }));
  const slots = { feed: [{ day: "d", time: "09:00", iso: "1" }, { day: "d", time: "12:00", iso: "2" }, { day: "d", time: "19:00", iso: "3" }], story: [] };
  assert.deepEqual(planLibrary(items, slots).map(p => p.type + ":" + p.items.map(i => i.id).join(",")), ["post:g0", "post:g1", "post:g2"]);

  const env = fakeEnv();
  const form = new FormData();
  form.set("origem", "gemini");
  form.append("images", new File([png(1080, 1350, 7)], "gemini-01-post.jpg", { type: "image/png" }));
  form.append("images", new File([png(1080, 1350, 8)], "gemini-02-post.jpg", { type: "image/png" }));
  const now = new Date("2026-10-28T12:30:00Z");
  assert.equal((await addToLibrary(env, client, form, now)).added, 2);
  const forms = [];
  await organizeLibrary(env, client, now, { upload: async (e, f) => { forms.push(f); return { id: "p" + forms.length }; }, caption: async () => "Legenda", removeDuplicates: false });
  assert.ok(forms.length >= 2);
  assert.ok(forms.every(f => f.get("type") === "post" && f.get("fotoLimpa") === "1"));
});

test("subir: repetida é descartada; organizar programa tudo esperando aprovação e marca na biblioteca", async () => {
  const env = fakeEnv();
  const form = new FormData();
  form.append("images", new File([png(1080, 1350, 1)], "a.png", { type: "image/png" }));
  form.append("images", new File([png(1080, 1350, 2)], "b.png", { type: "image/png" }));
  form.append("images", new File([png(1080, 1920, 3)], "s.png", { type: "image/png" }));
  form.append("images", new File([png(1080, 1350, 1)], "a-de-novo.png", { type: "image/png" }));
  const now = new Date("2026-10-28T12:30:00Z"); // 09h30 em Brasília
  const up = await addToLibrary(env, client, form, now);
  assert.equal(up.added, 3);
  assert.deepEqual(up.duplicates, ["a-de-novo.png"]);
  const again = new FormData();
  again.append("images", new File([png(1080, 1350, 2)], "b.png", { type: "image/png" }));
  assert.equal((await addToLibrary(env, client, again, now)).added, 0);

  const forms = [];
  const res = await organizeLibrary(env, client, now, {
    upload: async (e, f) => { forms.push(f); return { id: "p" + forms.length }; },
    caption: async () => "Legenda. Comente QUERO.", removeDuplicates: false
  });
  assert.equal(res.failed.length, 0);
  // 09h já passou: o lote de 2 vira post às 12h e 19h; o story vai às 12h.
  assert.deepEqual(forms.map(f => f.get("type") + "@" + f.get("date") + " " + f.get("time")).sort(),
    ["post@2026-10-28 12:00", "post@2026-10-28 19:00", "story@2026-10-28 12:00"]);
  forms.forEach(f => { assert.equal(f.get("approval"), "cliente"); assert.equal(f.get("noDuplicate"), "1"); });
  assert.equal(forms.find(f => f.get("type") === "story").get("caption"), null);
  assert.ok(libraryView(res.items).every(i => i.status === "programado"));
});

test("dia que já tem postagem é pulado inteiro; story e feed contam separado", async () => {
  const env = fakeEnv();
  // Post das 09h de hoje (já passou) ocupa o dia de hoje para o feed.
  env.db.exec(`INSERT INTO post_ledger(id, client_id, scheduled_for, status, approval_status, payload_json) VALUES('x','cli','2026-10-28T12:00:00.000Z','published','approved','{}')`);
  // Amanhã já tem post às 19h: o dia todo fica de fora para o feed.
  env.db.exec(`INSERT INTO post_ledger(id, client_id, scheduled_for, status, approval_status, payload_json) VALUES('y','cli','2026-10-29T22:00:00.000Z','ready','pending','{}')`);
  const s = await freeSlots(env, "cli", new Date("2026-10-28T12:30:00Z"), 3);
  assert.deepEqual(s.feed.map(x => x.day + " " + x.time), ["2026-10-30 09:00", "2026-10-30 12:00", "2026-10-30 19:00"]);
  assert.deepEqual(s.story.map(x => x.day + " " + x.time).slice(0, 2), ["2026-10-28 12:00", "2026-10-28 19:00"]);
  // Post que a própria Biblioteca programou não fecha o dia, só o horário dele.
  const own = await freeSlots(env, "cli", new Date("2026-10-28T12:30:00Z"), 2, new Set(["y"]));
  assert.deepEqual(own.feed.map(x => x.day + " " + x.time), ["2026-10-29 09:00", "2026-10-29 12:00"]);
});

test("fila: posts repetidos (mesma imagem) que ainda não saíram são tirados, fica o primeiro", async () => {
  const env = fakeEnv();
  await env.MEDIA.put("posts/cli/1/imagem.jpg", new Uint8Array([1, 2, 3]));
  await env.MEDIA.put("posts/cli/2/imagem.jpg", new Uint8Array([1, 2, 3]));
  await env.MEDIA.put("posts/cli/3/imagem.jpg", new Uint8Array([9, 9]));
  for (const [id, when] of [["1", "2026-10-29T12:00:00.000Z"], ["2", "2026-10-30T12:00:00.000Z"], ["3", "2026-10-31T12:00:00.000Z"]]) {
    env.db.exec(`INSERT INTO post_ledger(id, client_id, scheduled_for, status, approval_status, payload_json) VALUES('${id}','cli','${when}','ready','pending','{"imageUrl":"https://x/media/posts/cli/${id}/imagem.jpg"}')`);
  }
  const removed = [];
  const n = await removeQueuedDuplicates(env, client, new Date("2026-10-28T12:00:00Z"), async (e, c, id) => removed.push(id));
  assert.equal(n, 1);
  assert.deepEqual(removed, ["2"]);
});

test("trocar imagem de post programado: grava com outro nome e troca o endereço no post", async () => {
  const { replaceProgrammedImage } = await import("../src/art-library.js");
  const env = fakeEnv();
  env.PUBLIC_BASE_URL = "https://x";
  const now = new Date("2026-10-28T12:30:00Z");
  const form = new FormData();
  form.append("images", new File([png(1080, 1350, 1)], "a.png", { type: "image/png" }));
  form.append("images", new File([png(1080, 1350, 2)], "b.png", { type: "image/png" }));
  await addToLibrary(env, client, form, now);
  const forms = [];
  const res = await organizeLibrary(env, client, now, {
    upload: async (e, f) => {
      forms.push(f);
      const id = "p" + forms.length;
      const urls = f.getAll("images").map((_, i) => `https://x/media/posts/cli/${id}/${f.get("type") === "carousel" ? "cartao-" + (i + 1) : "imagem"}.jpg`);
      env.db.exec(`INSERT INTO post_ledger(id, client_id, scheduled_for, status, approval_status, payload_json) VALUES('${id}','cli','2026-10-29T15:00:00.000Z','ready','pending','${JSON.stringify({ imageUrl: urls[0], formatBuild: { carouselUrls: urls } })}')`);
      return { id };
    },
    caption: async () => "Legenda", removeDuplicates: false
  });
  const card2 = res.items.filter(i => i.status === "programado").sort((a, b) => a.name.localeCompare(b.name))[1];
  const out = await replaceProgrammedImage(env, client, card2.id, new File([new Uint8Array([0xff, 0xd8, 1])], "t.jpg", { type: "image/jpeg" }));
  const rows = env.db.prepare("SELECT payload_json FROM post_ledger").all().map(r => r.payload_json);
  assert.equal(rows.filter(p => /-texto-/.test(p)).length, 1, "endereço novo só no post certo");
  assert.ok([...env.store.keys()].some(k => /-texto-/.test(k)), "imagem nova gravada");
  assert.ok(out.items.find(i => i.id === card2.id).withText);
  // Post já publicado não muda.
  env.db.exec("UPDATE post_ledger SET status='published'");
  await assert.rejects(() => replaceProgrammedImage(env, client, card2.id, new File([new Uint8Array([0xff, 0xd8, 2])], "t.jpg", { type: "image/jpeg" })), /library_already_published/);
});

// Completar um período (Rodrigo, 20/11/2026): até 2 posts e 2 stories por dia, mesmo em dia com post.
test("fillSlots completa até 2 posts e 2 stories por dia sem usar horário ocupado", async () => {
  const { fillSlots } = await import("../src/art-library.js");
  const rows = [
    { scheduled_for: "2026-11-21T12:00:00.000Z", fmt: "post" },
    { scheduled_for: "2026-11-22T12:00:00.000Z", fmt: "post" },
    { scheduled_for: "2026-11-22T15:00:00.000Z", fmt: "post" }
  ];
  const env = { DB: { prepare: () => ({ bind: () => ({ all: async () => ({ results: rows }) }) }) } };
  const s = await fillSlots(env, "c", "2026-11-22", new Date("2026-11-20T18:00:00Z"));
  const feed21 = s.feed.filter(x => x.day === "2026-11-21").map(x => x.time);
  assert.deepEqual(feed21, ["12:00"]);
  assert.equal(s.feed.filter(x => x.day === "2026-11-22").length, 0);
  assert.deepEqual(s.story.filter(x => x.day === "2026-11-21").map(x => x.time), ["12:00", "19:00"]);
  assert.equal(s.feed.some(x => x.day === "2026-11-23"), false);
});

test("02/12: artes com texto e dia/hora escolhidos — vão no horário pedido, com jaTemTexto e sem fotoLimpa", async () => {
  const env = fakeEnv();
  const form = new FormData();
  form.set("origem", "gemini");
  form.set("jaTemTexto", "1");
  form.set("agenda", JSON.stringify([{ date: "2026-12-10", time: "09:00", type: "post" }, { date: "2026-12-10", time: "17:00", type: "story" }]));
  form.append("images", new File([png(1080, 1350, 41)], "p.png", { type: "image/png" }));
  form.append("images", new File([png(1080, 1920, 42)], "s.png", { type: "image/png" }));
  const now = new Date("2026-12-02T22:00:00Z");
  assert.equal((await addToLibrary(env, client, form, now)).added, 2);
  const forms = [];
  await organizeLibrary(env, client, now, { upload: async (e, f) => { forms.push(f); return { id: "p" + forms.length }; }, caption: async () => "Legenda", removeDuplicates: false });
  assert.deepEqual(forms.map(f => f.get("type") + "@" + f.get("date") + " " + f.get("time")), ["post@2026-12-10 09:00", "story@2026-12-10 17:00"]);
  assert.ok(forms.every(f => f.get("jaTemTexto") === "1" && f.get("fotoLimpa") !== "1"));
});
