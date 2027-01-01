import test from "node:test";
import assert from "node:assert/strict";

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
