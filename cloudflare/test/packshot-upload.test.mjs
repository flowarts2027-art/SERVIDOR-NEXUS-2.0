import test from "node:test";
import assert from "node:assert/strict";
import { pickProductBySpecies, parseIsCat } from "../src/packshot.js";

const catalog = { quatree: [
  { arquivo: "a.webp", nome: "Cão A", especie: "cao" },
  { arquivo: "b.webp", nome: "Gato B", especie: "gato" },
  { arquivo: "c.webp", nome: "Cão C", especie: "cao" },
  { arquivo: "q.webp", nome: "Qualidy X", especie: "cao" }
] };

test("02/12: foto do Gemini com gato ganha embalagem de gato; com cão, de cão", () => {
  assert.equal(pickProductBySpecies(catalog, "quatree", "gato", 0).nome, "Gato B");
  assert.equal(pickProductBySpecies(catalog, "quatree", "cao", 0).especie, "cao");
  const nomes = new Set([0, 1].map(n => pickProductBySpecies(catalog, "quatree", "cao", n).nome));
  assert.deepEqual([...nomes].sort(), ["Cão A", "Cão C"]);
});

test("02/12: Qualidy nunca entra e marca sem catálogo devolve null", () => {
  for (let n = 0; n < 10; n++) assert.notEqual(pickProductBySpecies(catalog, "quatree", "cao", n).nome, "Qualidy X");
  assert.equal(pickProductBySpecies(catalog, "adimax", "cao", 0), null);
});

test("02/12: resposta da IA sobre gato", () => {
  assert.equal(parseIsCat("YES"), true);
  assert.equal(parseIsCat("Sim, há um gato"), true);
  assert.equal(parseIsCat("NO"), false);
  assert.equal(parseIsCat(null), false);
});
