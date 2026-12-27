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

// Linha de base real: leitura do Search Console em 07/12/2026.
const BASELINE = JSON.parse(
  fs.readFileSync(new URL("./baseline-2026-12-07.json", import.meta.url), "utf8")
);

test("baseline: 10 indexadas, 36 não indexadas, 0 cliques em 28 dias", () => {
  const coverage = parseCoverage(BASELINE.coverage);
  assert.equal(coverage.indexed, 10);
  assert.equal(coverage.notIndexedTotal, 36);
  assert.equal(coverage.byReason.noindex, 19);
  assert.equal(coverage.problemPages, 19 + 4 + 2); // noindex + robots + 404
  const perf = parsePerformance(BASELINE.performance);
  assert.equal(perf.clicks, 0);
  assert.equal(perf.impressions, 93);
  assert.equal(perf.averagePosition, 10.6);
});

test("baseline: sitemap principal processado, sitemap antigo com erro", () => {
  const sitemaps = parseSitemaps(BASELINE.sitemaps);
  const main = sitemaps.find((s) => s.isMain);
  assert.equal(main.status, "processed");
  assert.equal(main.errors, 0);
  const old = sitemaps.find((s) => !s.isMain);
  assert.equal(old.status, "error");
});

test("primeira rodada: só resume, sem alarme", () => {
  const result = diffSnapshots(BASELINE, null);
  assert.equal(result.firstRun, true);
  assert.deepEqual(result.alerts, []);
  assert.equal(result.summary.indexed, 10);
  assert.equal(result.summary.sitemapOk, true);
});

test("queda de indexadas e crescimento de noindex geram erro", () => {
  const worse = structuredClone(BASELINE);
  worse.coverage.indexed = 8;
  worse.coverage.notIndexed.find((i) => i.reason === "noindex").count = 21;
  const result = diffSnapshots(worse, BASELINE);
  assert.equal(result.firstRun, false);
  const codes = result.alerts.map((a) => a.code);
  assert.ok(codes.includes("indexed_down"));
  assert.ok(codes.includes("not_indexed_up"));
  assert.equal(result.alerts.find((a) => a.code === "indexed_down").level, "error");
  assert.equal(result.alerts.find((a) => a.code === "not_indexed_up").level, "error");
});

test("canônica e redirecionamento crescendo são só informação, não erro", () => {
  const changed = structuredClone(BASELINE);
  changed.coverage.notIndexed.find((i) => i.reason === "redirect").count = 7;
  const result = diffSnapshots(changed, BASELINE);
  const alert = result.alerts.find((a) => a.code === "not_indexed_up");
  assert.equal(alert.level, "info");
});

test("0 cliques com impressões gera aviso de sem cliques", () => {
  const result = diffSnapshots(BASELINE, BASELINE);
  const alert = result.alerts.find((a) => a.code === "no_clicks");
  assert.ok(alert);
  assert.equal(alert.level, "warning");
  assert.match(alert.message, /93 vezes/);
});

test("sitemap principal com erro gera erro; sitemap antigo, só informação", () => {
  const broken = structuredClone(BASELINE);
  broken.sitemaps[0].errors = 2;
  const result = diffSnapshots(broken, BASELINE);
  assert.ok(result.alerts.some((a) => a.code === "sitemap_error" && a.level === "error"));
  assert.ok(result.alerts.some((a) => a.code === "old_sitemap_error" && a.level === "info"));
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
  assert.equal(result.summary.indexed, 10);
  assert.equal(result.summary.clicks28d, 0);
  assert.ok(!result.alerts.some((a) => a.code === "indexed_down"));
});

test("formatReport traz os números da linha de base", () => {
  const result = diffSnapshots(BASELINE, null);
  const text = formatReport(result);
  assert.match(text, /Indexadas: 10/);
  assert.match(text, /Não indexadas: 36/);
  assert.match(text, /0 cliques, 93 impressões, posição média 10\.6/);
});
