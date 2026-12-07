import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  parseCoverage,
  parsePerformance,
  parseSitemaps,
  diffSnapshots,
  formatReport,
} from "./index.js";

// Linha de base: verificação pública em 07/12/2026 (sem números do
// Search Console ainda — ver baseline-2026-12-07.json).
const BASELINE = JSON.parse(
  fs.readFileSync(new URL("./baseline-2026-12-07.json", import.meta.url), "utf8")
);

test("baseline: busca pública com 0 resultados, sitemap com 6 URLs", () => {
  const coverage = parseCoverage(BASELINE.coverage);
  assert.equal(coverage.indexed, 0);
  assert.equal(coverage.notIndexedTotal, 0);
  const perf = parsePerformance(BASELINE.performance);
  assert.equal(perf.clicks, 0);
  assert.equal(perf.impressions, 0);
  const sitemaps = parseSitemaps(BASELINE.sitemaps);
  const main = sitemaps.find((s) => s.isMain);
  assert.equal(main.status, "processed");
  assert.equal(main.errors, 0);
  assert.equal(main.contents[0].submitted, 6);
});

test("primeira rodada: só resume, sem alarme", () => {
  const result = diffSnapshots(BASELINE, null);
  assert.equal(result.firstRun, true);
  assert.deepEqual(result.alerts, []);
  assert.equal(result.summary.indexed, 0);
  assert.equal(result.summary.sitemapOk, true);
});

test("primeira página indexada é melhora, não alarme", () => {
  const better = structuredClone(BASELINE);
  better.coverage.indexed = 1;
  const result = diffSnapshots(better, BASELINE);
  assert.ok(!result.alerts.some((a) => a.code === "indexed_down"));
});

test("sitemap principal com erro gera erro", () => {
  const broken = structuredClone(BASELINE);
  broken.sitemaps[0].errors = 2;
  const result = diffSnapshots(broken, BASELINE);
  assert.ok(result.alerts.some((a) => a.code === "sitemap_error" && a.level === "error"));
  assert.equal(result.summary.sitemapOk, false);
});

test("ação manual nova gera erro", () => {
  const manual = structuredClone(BASELINE);
  manual.manualAction = "spam de conteúdo gerado";
  const result = diffSnapshots(manual, BASELINE);
  assert.ok(result.alerts.some((a) => a.code === "manual_action" && a.level === "error"));
});

test("sem mudança: resumo certo e nenhum alarme de cobertura", () => {
  const result = diffSnapshots(BASELINE, BASELINE);
  assert.equal(result.summary.indexed, 0);
  assert.equal(result.summary.clicks28d, 0);
  assert.ok(!result.alerts.some((a) => a.code === "indexed_down"));
});

test("formatReport traz os números da linha de base", () => {
  const result = diffSnapshots(BASELINE, null);
  const text = formatReport(result);
  assert.match(text, /Indexadas: 0/);
  assert.match(text, /0 cliques, 0 impressões/);
});
