import test from "node:test";
import assert from "node:assert/strict";
import { planoDoCliente, PLANO_DIARIO, SLOT_TIMES } from "../src/art-library.js";

test("plano por dia: Adimax e Quatree com 1 post (9h) e 1 story (12h); outros clientes como antes", () => {
  for (const id of ["adimax-eduardo-soares", "quatree-dog"]) {
    const p = planoDoCliente(id);
    assert.deepEqual(p.feed, ["09:00"]);
    assert.deepEqual(p.story, ["12:00"]);
    assert.deepEqual(p.porDia, { feed: 1, story: 1 });
  }
  const outro = planoDoCliente("daniela-martins");
  assert.deepEqual(outro.feed, SLOT_TIMES);
  assert.deepEqual(outro.porDia, { feed: 2, story: 2 });
  assert.ok(Object.isFrozen(PLANO_DIARIO));
});
