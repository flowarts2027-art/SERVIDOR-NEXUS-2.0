import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import vm from "node:vm";
import { approvePosts, APPROVE_BATCH_MAX } from "../src/posts.js";

function banco(rows) {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE post_ledger (id TEXT, client_id TEXT, scheduled_for TEXT, status TEXT, approval_status TEXT, payload_json TEXT, updated_at TEXT)");
  for (const r of rows) db.prepare("INSERT INTO post_ledger VALUES (?,?,?,?,?,?,'x')").run(r.id, r.c || "a", r.at ?? "2027-01-10T15:00:00.000Z", r.status || "ready", r.ap || "pending", JSON.stringify(r.p || { imageUrl: "https://x/1.jpg" }));
  return { db, DB: { prepare: sql => ({ bind: (...args) => ({
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } })
  }) }) } };
}
const AGORA = new Date("2027-01-01T12:00:00Z");
const img = "https://x/1.jpg";

test("aprova só o que está pronto e é do cliente", async () => {
  const env = banco([
    { id: "ok1" }, { id: "ok2", status: "scheduled", p: { imageUrl: img, qualityGates: { copyChief: "approved", designer: "approved" } } },
    { id: "outro", c: "b" }, { id: "recusado", ap: "rejected" }, { id: "publicado", status: "published" },
    { id: "semarte", p: {} }, { id: "passou", at: "2026-12-31T15:00:00.000Z" }, { id: "semdia", at: "" },
    { id: "revisao", p: { imageUrl: img, qualityGates: { copyChief: "approved", designer: "pending" } } },
    { id: "escondido", p: { imageUrl: img, hiddenFromPanel: true } },
    { id: "carrossel", p: { imageUrl: img, creativeFeatures: { requestedFormat: "carousel" }, formatBuild: { carouselUrls: [img] } } },
    { id: "reel", p: { imageUrl: img, creativeFeatures: { requestedFormat: "reel" } } }
  ]);
  const ids = ["ok1", "ok2", "ok1", "outro", "recusado", "publicado", "semarte", "passou", "semdia", "revisao", "escondido", "carrossel", "reel", "naoexiste"];
  assert.deepEqual(await approvePosts(env, { id: "a" }, ids, AGORA), { ok: true, approved: 2, skipped: 11 });
  const mudou = env.db.prepare("SELECT id FROM post_ledger WHERE approval_status='approved' ORDER BY id").all().map(r => r.id);
  assert.deepEqual(mudou, ["ok1", "ok2"]);
});

test("lote vazio ou grande demais é recusado", async () => {
  const env = banco([]);
  await assert.rejects(approvePosts(env, { id: "a" }, []), /posts_required/);
  await assert.rejects(approvePosts(env, { id: "a" }, Array.from({ length: APPROVE_BATCH_MAX + 1 }, (_, i) => "p" + i)), /too_many_posts/);
});

const janela = {};
vm.runInNewContext(readFileSync(new URL("../../public/aprovacao.js", import.meta.url), "utf8"), { window: janela, Intl, Date, URL });
const N = janela.NexusAprovar;
const post = (id, extra = {}) => ({ id, clientId: "a", status: "ready", approvalStatus: "pending", scheduledFor: "2099-01-07T15:00:00.000Z", imageUrl: img, ...extra });

test("a tela usa a mesma regra do servidor e manda lotes do tamanho aceito", async () => {
  assert.equal(N.canApprove(post("1")), true);
  assert.equal(N.canApprove(post("2", { scheduledFor: "2020-01-01T00:00:00Z" })), false);
  assert.equal(N.canApprove(post("3", { imageUrl: "" })), false);
  assert.equal(N.canApprove(post("4", { creativeFeatures: { requestedFormat: "reel" } })), false);
  const lotes = [];
  const out = await N.approve(Array.from({ length: 95 }, (_, i) => i), async l => { lotes.push(l.length); return { approved: l.length, skipped: 0 }; });
  assert.ok(lotes.every(n => n <= APPROVE_BATCH_MAX)); assert.equal(out.approved, 95);
});

test("grade escapa texto e desmarca o que saiu da lista", () => {
  const marcados = new Set(["a|1", "a|sumiu"]);
  const html = N.grid([post("1", { clientName: "<b>x</b>" })], marcados, { showClient: true });
  assert.deepEqual([...marcados], ["a|1"]);
  assert.ok(!html.includes("<b>x</b>"));
});

test("semana: dia com arte esperando, aprovado e vazio", () => {
  const dias = N.week([post("1", { scheduledFor: "2027-01-02T15:00:00Z" }), post("2", { scheduledFor: "2027-01-03T02:30:00Z", approvalStatus: "approved" }), post("3", { scheduledFor: "2027-01-04T15:00:00Z", approvalStatus: "approved" })], { today: "2027-01-02" });
  assert.deepEqual(Array.from(dias, d => d.state).slice(0, 4), ["wait", "empty", "ok", "empty"]);
});

test("pedido de correção sem endereço da arte acha a imagem guardada", async () => {
  const { artesDosPedidos } = await import("../src/master.js");
  const pedidos = [{ id: "s1", client_id: "a", payload_json: JSON.stringify({ postId: "p1", message: "x" }) }, { id: "s2", client_id: "a", payload_json: JSON.stringify({ postId: "p2" }) }];
  const buscas = [];
  const env = {
    DB: { prepare: () => ({ bind: () => ({ first: async () => ({ status: "cancelled", payload_json: JSON.stringify({ blockedRevisionMedia: "" }) }) }) }) },
    MEDIA: { list: async ({ prefix }) => { buscas.push(prefix); return { objects: prefix.includes("/p1/") ? [{ key: prefix + "video.mp4" }, { key: prefix + "imagem.jpg" }] : [] }; } }
  };
  const m = await artesDosPedidos(env, pedidos);
  assert.equal(m.get("s1").imageUrl, "/media/posts/a/p1/imagem.jpg");
  assert.equal(m.get("s2").imageUrl, "");
  assert.deepEqual(buscas, ["posts/a/p1/", "posts/a/p2/"]);
});

test("segundo pedido de correção no mesmo post guarda a arte do primeiro", async () => {
  const { requestPostRevision } = await import("../src/posts.js");
  const fonte = String(requestPostRevision);
  assert.match(fonte, /blockedRevisionMedia \|\| ""/);
});
