import test from "node:test";
import assert from "node:assert/strict";
import { pickSource, dayHas, captionRepeats, artFormat, runRepeatArts, REPEAT_ART_CLIENTS } from "../src/repeat-arts.js";

const ORIGIN = "https://painel.example";
const row = (id, day, time, status = "published", extra = {}) => ({
  id, client_id: "sabor-do-campo", status, approval_status: "approved",
  scheduled_for: new Date(day + "T" + time + ":00-03:00").toISOString(),
  caption: extra.caption ?? (id.includes("story") ? "" : "Legenda " + id),
  payload: { imageUrl: ORIGIN + "/media/posts/sabor-do-campo/" + id + "/x.jpg", ...(extra.payload || {}) }
});

test("só o Sabor do Campo repete artes; a Sheila e a Rose (GILTEC) não", () => {
  assert.deepEqual([...REPEAT_ART_CLIENTS], ["sabor-do-campo"], "Sheila saiu da repetição em 02/12/2026");
});

test("formato: post e story de imagem; story em vídeo fica de fora", () => {
  assert.equal(artFormat(row("upload-feed-a", "2026-11-20", "09:32")), "post");
  assert.equal(artFormat(row("upload-story-a", "2026-11-20", "17:37")), "story");
  assert.equal(artFormat(row("upload-story-v", "2026-11-20", "17:37", "published", { payload: { formatBuild: { videoUrl: "v.mp4" } } })), "");
});

test("escolhe a arte que saiu há mais tempo e nunca repete antes de 5 dias", () => {
  const rows = [
    row("upload-feed-velho", "2026-11-20", "09:32"),
    row("upload-feed-novo", "2026-11-27", "09:32"),
    row("upload-feed-meio", "2026-11-22", "09:32")
  ];
  assert.equal(pickSource(rows, "post", "2026-11-29").id, "upload-feed-velho");
  // A velha já foi repetida no dia 28: passa a vez para a do dia 22.
  rows.push(row("upload-feed-rep", "2026-11-28", "09:32", "published", { payload: { repeatOf: "upload-feed-velho" } }));
  assert.equal(pickSource(rows, "post", "2026-11-29").id, "upload-feed-meio");
  // Tudo usado nos últimos 5 dias: não repete nada.
  assert.equal(pickSource(rows.slice(1), "post", "2026-11-24"), null);
});

test("dia que já tem peça não ganha outra; recusada ou com falha não conta", () => {
  const rows = [row("upload-feed-a", "2026-11-29", "09:32", "ready")];
  assert.equal(dayHas(rows, "post", "2026-11-29"), true);
  assert.equal(dayHas(rows, "story", "2026-11-29"), false);
  assert.equal(dayHas([row("upload-feed-b", "2026-11-29", "09:32", "failed")], "post", "2026-11-29"), false);
  assert.equal(dayHas([{ ...row("upload-feed-c", "2026-11-29", "09:32", "ready"), approval_status: "rejected" }], "post", "2026-11-29"), false);
});

test("legenda igual a uma já publicada é reconhecida", () => {
  const prev = ["Sua obra merece praticidade e equipamentos adequados. Fale com a equipe da Giltec Locações"];
  assert.equal(captionRepeats(prev[0], prev), true);
  assert.equal(captionRepeats("Betoneira e martelete para alugar hoje no Rio", prev), false);
});

function fakeEnv(rows) {
  const media = new Map(rows.map(r => [r.payload.imageUrl.split("/media/")[1], new Uint8Array([1, 2, 3])]));
  const inserted = [];
  const updated = [];
  const DB = {
    prepare(sql) {
      const stmt = { args: [], bind(...a) { stmt.args = a; return stmt; } };
      // Só o Sabor do Campo existe neste banco falso (desde 02/12/2026 é o único da lista).
      stmt.first = async () => sql.includes("FROM clients") && stmt.args.includes("sabor-do-campo")
        ? { id: "sabor-do-campo", name: "Sabor do Campo", niche: "locação de equipamentos para construção", instagram: "giltec", status: "online", config_json: "{}" }
        : null;
      stmt.all = async () => sql.includes("FROM post_ledger WHERE client_id=?1 ORDER BY")
        ? { results: rows.map(r => ({ ...r, payload_json: JSON.stringify(r.payload) })) }
        : { results: [] };
      stmt.run = async () => {
        if (sql.startsWith("INSERT INTO post_ledger")) inserted.push(stmt.args);
        if (sql.startsWith("UPDATE post_ledger")) updated.push(stmt.args);
        return { meta: { changes: 1 } };
      };
      return stmt;
    }
  };
  const MEDIA = {
    async get(key) { const b = media.get(key); return b ? { arrayBuffer: async () => b.buffer } : null; },
    async put(key, body) { media.set(key, body); }
  };
  return { env: { DB, MEDIA, PUBLIC_BASE_URL: ORIGIN }, inserted, updated, media };
}

test("às 21h cria o post e o story de amanhã, no mesmo horário, com arte copiada e legenda nova", async () => {
  const rows = [
    row("upload-feed-a", "2026-11-20", "09:32"),
    row("upload-story-a", "2026-11-20", "17:37")
  ];
  const { env, inserted, media } = fakeEnv(rows);
  const out = await runRepeatArts(env, new Date("2026-11-28T21:15:00-03:00"));
  assert.equal(out.date, "2026-11-29");
  assert.equal(inserted.length, 2);
  const [feed, story] = inserted;
  assert.equal(feed[2], new Date("2026-11-29T09:32:00-03:00").toISOString());
  assert.equal(story[2], new Date("2026-11-29T17:37:00-03:00").toISOString());
  assert.ok(feed[4] && feed[4] !== "Legenda upload-feed-a");
  assert.equal(story[4], "");
  const payload = JSON.parse(feed[5]);
  assert.equal(payload.repeatOf, "upload-feed-a");
  assert.equal(payload.createdBy, "agente-repete");
  assert.ok(media.has(payload.imageUrl.split("/media/")[1]));
});

test("post de amanhã com legenda já publicada ganha legenda nova e não é duplicado", async () => {
  const same = "Sua obra merece praticidade e equipamentos adequados";
  const rows = [
    row("upload-feed-a", "2026-11-20", "09:32", "published", { caption: same }),
    row("upload-feed-b", "2026-11-29", "09:32", "ready", { caption: same }),
    row("upload-story-a", "2026-11-29", "17:37", "ready")
  ];
  const { env, inserted, updated } = fakeEnv(rows);
  await runRepeatArts(env, new Date("2026-11-28T21:15:00-03:00"));
  assert.equal(inserted.length, 0);
  assert.equal(updated.length, 1);
  assert.equal(updated[0][0], "upload-feed-b");
  assert.equal(captionRepeats(updated[0][1], [same]), false);
});

test("fora das 21h-23h e das 6h-8h não faz nada", async () => {
  const { env, inserted } = fakeEnv([row("upload-feed-a", "2026-11-20", "09:32")]);
  const out = await runRepeatArts(env, new Date("2026-11-28T14:00:00-03:00"));
  assert.equal(out.ran, false);
  assert.equal(inserted.length, 0);
});
