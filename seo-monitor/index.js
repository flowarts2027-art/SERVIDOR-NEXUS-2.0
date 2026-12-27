// Monitor de SEO do flowarts.com.br — só leitura, nunca pede indexação.
//
// O que ele faz: lê a API do Search Console (conta flowarts2027@gmail.com)
// e compara com o último estado salvo. Avisa quando muda alguma coisa.
// O que ele NÃO faz: não sobe posição, não manda mensagem para o Google,
// não pede indexação em massa e não usa a API de Indexação (ela só serve
// para vaga de emprego e vídeo ao vivo — o site não tem nenhum dos dois).
// Pedir a mesma URL de novo não faz o Google rastrear mais rápido e
// tentar burlar o limite pode fazer o site perder acesso. Fonte:
// https://developers.google.com/search/docs/crawling-indexing/ask-google-to-recrawl

export const SITE_URL = "sc-domain:flowarts.com.br";
export const SITE_HOST = "https://flowarts.com.br";
export const SITEMAP_URL = "https://flowarts.com.br/sitemap.xml";
export const SEARCH_CONSOLE_API = "https://searchconsole.googleapis.com/webmasters/v3";

// Motivos de "não indexada" que o Search Console devolve no relatório
// de Páginas. Só estes contam como problema a investigar; "canônica
// adequada" e "redirecionamento" costumam ser intencionais.
export const PROBLEM_REASONS = ["noindex", "blockedByRobotsTxt", "notFound404"];
export const REASON_LABELS = {
  noindex: "Excluída pela tag “noindex”",
  alternateWithProperCanonical: "Página alternativa com tag canônica adequada",
  redirect: "Página com redirecionamento",
  blockedByRobotsTxt: "Bloqueada pelo robots.txt",
  notFound404: "Não encontrado (404)",
  crawledNotIndexed: "Rastreada, mas não indexada no momento",
  discoveredNotIndexed: "Detectada, mas não indexada no momento",
};

export function reasonLabel(reason) {
  return REASON_LABELS[reason] || reason;
}

// Normaliza a resposta do relatório de Páginas (cobertura) para um
// objeto simples. `coverage` é o que o Search Console mostra em
// "Páginas": { indexed, notIndexed: [{ reason, count }] }.
export function parseCoverage(coverage = {}) {
  const notIndexed = Array.isArray(coverage.notIndexed) ? coverage.notIndexed : [];
  const byReason = {};
  let problemPages = 0;
  for (const item of notIndexed) {
    const count = Number(item.count) || 0;
    byReason[item.reason] = count;
    if (PROBLEM_REASONS.includes(item.reason)) problemPages += count;
  }
  return {
    indexed: Number(coverage.indexed) || 0,
    notIndexedTotal: notIndexed.reduce((n, i) => n + (Number(i.count) || 0), 0),
    byReason,
    problemPages,
  };
}

// Normaliza a resposta da Search Analytics API (últimos 28 dias).
// `rows` é a lista de linhas por consulta; `totals` é o total do período.
export function parsePerformance({ rows = [], totals = {} } = {}) {
  const queries = rows
    .map((r) => ({
      query: r.keys?.[0] || "",
      clicks: Number(r.clicks) || 0,
      impressions: Number(r.impressions) || 0,
      position: Number(r.position) || 0,
    }))
    .filter((q) => q.query);
  return {
    clicks: Number(totals.clicks) || 0,
    impressions: Number(totals.impressions) || 0,
    ctr: Number(totals.ctr) || 0,
    averagePosition: Number(totals.position) || 0,
    queries,
  };
}

// Normaliza a lista de sitemaps da API. O sitemap principal tem que
// estar "processed" (processado); um sitemap antigo de www com erro
// não serve e deve ser removido no Search Console.
export function parseSitemaps(sitemaps = []) {
  return sitemaps.map((s) => ({
    path: s.path || "",
    isMain: s.path === SITEMAP_URL,
    lastSubmitted: s.lastSubmitted || null,
    lastDownloaded: s.lastDownloaded || null,
    status: s.errors ? "error" : "processed",
    errors: Number(s.errors) || 0,
    warnings: Number(s.warnings) || 0,
    contents: (s.contents || []).map((c) => ({ type: c.type, submitted: Number(c.submitted) || 0, indexed: Number(c.indexed) || 0 })),
  }));
}

function coverageAlerts(now, before) {
  const alerts = [];
  if (now.indexed < before.indexed) {
    alerts.push({
      level: "error",
      code: "indexed_down",
      message: `Páginas indexadas caíram de ${before.indexed} para ${now.indexed}.`,
    });
  }
  for (const [reason, count] of Object.entries(now.byReason)) {
    const old = before.byReason?.[reason] || 0;
    if (count > old) {
      alerts.push({
        level: PROBLEM_REASONS.includes(reason) ? "error" : "info",
        code: "not_indexed_up",
        message: `“${reasonLabel(reason)}”: subiu de ${old} para ${count} páginas.`,
      });
    }
  }
  return alerts;
}

function performanceAlerts(now, before) {
  const alerts = [];
  if (before && now.clicks === 0 && now.impressions > 0) {
    alerts.push({
      level: "warning",
      code: "no_clicks",
      message: `O site apareceu ${now.impressions} vezes na busca nos últimos 28 dias e não recebeu nenhum clique.`,
    });
  }
  if (before && now.averagePosition > before.averagePosition + 2) {
    alerts.push({
      level: "warning",
      code: "position_down",
      message: `Posição média piorou de ${before.averagePosition} para ${now.averagePosition}.`,
    });
  }
  return alerts;
}

function sitemapAlerts(now) {
  const alerts = [];
  const main = now.find((s) => s.isMain);
  if (!main) {
    alerts.push({ level: "error", code: "sitemap_missing", message: `Sitemap principal ${SITEMAP_URL} não encontrado no Search Console.` });
  } else if (main.status === "error" || main.errors > 0) {
    alerts.push({ level: "error", code: "sitemap_error", message: `Sitemap principal com erro (${main.errors} erro(s)). Última leitura: ${main.lastDownloaded || "sem data"}.` });
  }
  for (const s of now.filter((s) => !s.isMain && s.status === "error")) {
    alerts.push({ level: "info", code: "old_sitemap_error", message: `Sitemap antigo com erro pode ser removido: ${s.path}.` });
  }
  return alerts;
}

// Compara o estado atual com o último estado salvo e devolve os avisos.
// Sem estado anterior (primeira leitura), só devolve o resumo, sem alarme.
export function diffSnapshots(current, previous) {
  const coverage = parseCoverage(current.coverage);
  const performance = parsePerformance(current.performance);
  const sitemaps = parseSitemaps(current.sitemaps);
  const summary = {
    checkedAt: current.checkedAt || new Date().toISOString(),
    indexed: coverage.indexed,
    notIndexedTotal: coverage.notIndexedTotal,
    problemPages: coverage.problemPages,
    clicks28d: performance.clicks,
    impressions28d: performance.impressions,
    averagePosition: performance.averagePosition,
    sitemapOk: sitemaps.some((s) => s.isMain && s.status === "processed" && s.errors === 0),
    manualAction: current.manualAction || "none",
  };
  if (!previous) return { summary, alerts: [], firstRun: true };
  const alerts = [
    ...coverageAlerts(coverage, parseCoverage(previous.coverage)),
    ...performanceAlerts(performance, parsePerformance(previous.performance)),
    ...sitemapAlerts(sitemaps),
  ];
  if (current.manualAction && current.manualAction !== "none" && current.manualAction !== previous.manualAction) {
    alerts.push({ level: "error", code: "manual_action", message: `Ação manual nova no Search Console: ${current.manualAction}.` });
  }
  return { summary, alerts, firstRun: false };
}

export function formatReport({ summary, alerts }) {
  const lines = [
    `SEO flowarts.com.br — ${summary.checkedAt.slice(0, 10)}`,
    `Indexadas: ${summary.indexed} · Não indexadas: ${summary.notIndexedTotal} (${summary.problemPages} com problema)`,
    `Últimos 28 dias: ${summary.clicks28d} cliques, ${summary.impressions28d} impressões, posição média ${summary.averagePosition}`,
    `Sitemap: ${summary.sitemapOk ? "processado, sem erro" : "COM PROBLEMA"} · Ação manual: ${summary.manualAction}`,
  ];
  if (!alerts.length) lines.push("Sem mudança desde a última verificação.");
  for (const a of alerts) lines.push(`[${a.level.toUpperCase()}] ${a.message}`);
  return lines.join("\n");
}
