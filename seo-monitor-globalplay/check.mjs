// Rodada do monitor de SEO — lê a API do Search Console e compara
// com o último estado salvo. Uso:
//
//   GOOGLE_SEARCH_CONSOLE_ACCESS_TOKEN="<token>" node seo-monitor/check.mjs
//
// O token é um access token OAuth2 da conta playprimetrafego@gmail.com, com
// o escopo https://www.googleapis.com/auth/webmasters.readonly.
// Ele NÃO vai para o repositório: passa por variável de ambiente ou
// por segredo do Cloudflare / do GitHub Actions (ver README.md).
//
// O estado fica em seo-monitor/state.json (não commitado — é dado da
// conta, não código). A primeira rodada só salva o estado, sem alarme.
// Saída: 0 = tudo certo ou só avisos informativos; 1 = erro novo ou
// queda de indexação; 2 = erro de leitura da API.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  SITE_URL,
  SEARCH_CONSOLE_API,
  diffSnapshots,
  formatReport,
} from "./index.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STATE_FILE = path.join(HERE, "state.json");

function daysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
}

const URL_INSPECTION_API = "https://searchconsole.googleapis.com/v1";

async function api(path, { token, method = "GET", body, base = SEARCH_CONSOLE_API } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`Search Console ${res.status} em ${path}: ${await res.text()}`);
  return res.json();
}

// A API do Search Console não tem um endpoint "quantas páginas estão
// indexadas". A cobertura vem da inspeção, URL por URL, das páginas do
// sitemap — por isso a rodada inspeciona no máximo 20 URLs por dia
// (a API de Inspeção aceita 2.000 consultas/dia; 20 é folga de sobra
// para um site com 8 URLs no sitemap).
export async function collectSnapshot({ token, fetchImpl = fetch, sitemapUrls = [] } = {}) {
  const analytics = await api(`/sites/${encodeURIComponent(SITE_URL)}/searchAnalytics/query`, {
    token,
    method: "POST",
    body: {
      startDate: daysAgo(28),
      endDate: daysAgo(1),
      dimensions: ["query"],
      rowLimit: 25,
    },
  });
  const sitemaps = await api(`/sites/${encodeURIComponent(SITE_URL)}/sitemaps`, { token });
  const coverage = { indexed: 0, notIndexed: [] };
  const byVerdict = {};
  for (const url of sitemapUrls.slice(0, 20)) {
    const inspection = await api("/urlInspection/index:inspect", {
      base: URL_INSPECTION_API,
      token,
      method: "POST",
      body: { inspectionUrl: url, siteUrl: SITE_URL, languageCode: "pt-BR" },
    });
    const verdict = inspection.inspectionResult?.indexStatusResult?.verdict || "UNKNOWN";
    byVerdict[verdict] = (byVerdict[verdict] || 0) + 1;
    if (verdict === "PASS") coverage.indexed += 1;
  }
  // O relatório de Páginas do painel (os 36 motivos de 07/12/2026) não
  // tem endpoint público; a rodada registra o que a inspeção viu e
  // deixa o detalhamento por motivo para a leitura no painel.
  coverage.notIndexed = Object.entries(byVerdict)
    .filter(([v]) => v !== "PASS")
    .map(([reason, count]) => ({ reason, count }));
  const rows = analytics.rows || [];
  const totalClicks = rows.reduce((n, r) => n + (r.clicks || 0), 0);
  const totalImpressions = rows.reduce((n, r) => n + (r.impressions || 0), 0);
  const weightedPosition = totalImpressions
    ? rows.reduce((n, r) => n + (r.impressions || 0) * (r.position || 0), 0) / totalImpressions
    : 0;
  return {
    checkedAt: new Date().toISOString(),
    coverage,
    performance: {
      rows: rows.map((r) => ({
        keys: r.keys,
        clicks: r.clicks,
        impressions: r.impressions,
        position: r.position,
      })),
      totals: {
        clicks: totalClicks,
        impressions: totalImpressions,
        ctr: totalImpressions ? totalClicks / totalImpressions : 0,
        position: Math.round(weightedPosition * 10) / 10,
      },
    },
    sitemaps: sitemaps.sitemap || [],
    manualAction: "unknown",
  };
}

export function loadState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
  } catch {
    return null;
  }
}

export function saveState(snapshot) {
  fs.writeFileSync(STATE_FILE, JSON.stringify(snapshot, null, 2) + "\n");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const token = process.env.GOOGLE_SEARCH_CONSOLE_ACCESS_TOKEN;
  if (!token) {
    console.error("Falta GOOGLE_SEARCH_CONSOLE_ACCESS_TOKEN. Ver seo-monitor/README.md.");
    process.exit(2);
  }
  const sitemapUrls = (process.env.SEO_MONITOR_URLS || "").split(",").map((s) => s.trim()).filter(Boolean);
  try {
    const current = await collectSnapshot({ token, sitemapUrls });
    const previous = loadState();
    const result = diffSnapshots(current, previous);
    console.log(formatReport(result));
    saveState(current);
    const hasError = result.alerts.some((a) => a.level === "error");
    process.exit(hasError ? 1 : 0);
  } catch (err) {
    console.error("Falha ao ler o Search Console:", err.message);
    process.exit(2);
  }
}
