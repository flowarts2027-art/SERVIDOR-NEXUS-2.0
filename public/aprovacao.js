// Aprovação em grade (01/01/2027), usada no Master e no painel do cliente.
// Antes cada post era aprovado um por um; uma campanha de mês tem 60. Aqui dá para marcar várias artes ou todas.
window.NexusAprovar = (() => {
  "use strict";
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const SP = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
  const HOUR = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
  const SHORT = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", day: "2-digit", month: "2-digit" });
  const WEEKDAY = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", weekday: "short" });
  const FORMAT = { reel: "Reels", carousel: "Carrossel", story: "Story", post: "Post" };
  const noon = key => new Date(key + "T12:00:00Z");
  const dayKey = value => { const d = new Date(String(value || "")); return Number.isNaN(d.getTime()) ? "" : SP.format(d); };
  const addDays = (key, n) => { const d = noon(key); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const weekStart = key => addDays(key, -((noon(key).getUTCDay() + 6) % 7));
  const image = post => { const url = String(post.imageUrl || post.publicImageUrl || post.formatBuild?.imageUrl || (post.formatBuild?.carouselUrls || [])[0] || ""); return /^https:\/\//i.test(url) ? url : ""; };
  const format = post => { const f = String(post.creativeFeatures?.requestedFormat || post.formatBuild?.kind || "post"); return FORMAT[f] ? f : "post"; };

  // Pode entrar no "aprovar várias": esperando, com arte pronta, revisada e com horário que ainda não passou.
  // O servidor confere tudo de novo antes de gravar.
  function canApprove(post, now = Date.now()) {
    if (String(post.approvalStatus || "") !== "pending" || !["ready", "scheduled"].includes(String(post.status || ""))) return false;
    if (post.hiddenFromPanel === true || !image(post)) return false;
    const at = Date.parse(String(post.scheduledFor || ""));
    if (!Number.isFinite(at) || at <= now) return false;
    if (format(post) === "carousel" && (post.formatBuild?.carouselUrls || []).length < 2) return false;
    const g = post.qualityGates;
    if (["reel", "carousel"].includes(String(post.creativeFeatures?.requestedFormat || "")) && g?.formatBuilder !== "approved") return false;
    return !g || typeof g !== "object" || (g.copyChief === "approved" && g.designer === "approved");
  }

  const byDate = (a, b) => (Date.parse(a.scheduledFor || "") || 0) - (Date.parse(b.scheduledFor || "") || 0);
  const keyOf = post => post.clientId + "|" + post.id;

  function tile(post, selected, showClient) {
    const key = keyOf(post), day = dayKey(post.scheduledFor), ok = canApprove(post), f = format(post), src = image(post);
    const when = day ? WEEKDAY.format(noon(day)).replace(".", "") + " " + SHORT.format(noon(day)) + " · " + HOUR.format(new Date(post.scheduledFor)) : "sem dia";
    return `<div class="ap-tile ap-${f}${selected.has(key) ? " is-on" : ""}">
      <button type="button" class="ap-open" data-ap-open="${esc(key)}" aria-label="Ver ${esc(FORMAT[f])} de ${esc(when)}">${src ? `<img src="${esc(src)}" alt="" loading="lazy" decoding="async">` : `<span class="ap-empty">Arte sendo criada</span>`}<span class="ap-kind">${esc(FORMAT[f])}</span></button>
      <label class="ap-check"><input type="checkbox" data-ap-pick="${esc(key)}" ${selected.has(key) ? "checked" : ""} ${ok ? "" : "disabled"}><span>${esc(when).replace(" · ", "<br>")}</span></label>
      ${showClient ? `<small class="ap-client">${esc(post.clientName || post.clientId)}</small>` : ""}
      ${ok ? "" : `<small class="ap-wait">${src ? "Veja antes de aprovar" : "Ainda não está pronta"}</small>`}
    </div>`;
  }

  // posts = só os que esperam aprovação. selected = Set guardado por quem chama.
  function grid(posts, selected, { showClient = false } = {}) {
    const list = [...posts].sort(byDate), ready = list.filter(post => canApprove(post));
    const valid = new Set(ready.map(keyOf));
    [...selected].forEach(key => { if (!valid.has(key)) selected.delete(key); });
    const weeks = new Map();
    for (const post of list) { const day = dayKey(post.scheduledFor), w = day ? weekStart(day) : ""; if (!weeks.has(w)) weeks.set(w, []); weeks.get(w).push(post); }
    const groups = [...weeks].map(([w, items]) => {
      const keys = items.filter(post => canApprove(post)).map(keyOf), all = keys.length > 0 && keys.every(key => selected.has(key));
      return `<section class="ap-week"><div class="ap-week-head"><h3>${w ? "Semana de " + SHORT.format(noon(w)) + " a " + SHORT.format(noon(addDays(w, 6))) : "Sem dia marcado"}</h3>
        ${keys.length ? `<button type="button" class="ap-link" data-ap-week="${esc(w)}">${all ? "Desmarcar semana" : "Marcar semana"}</button>` : ""}</div>
        <div class="ap-grid">${items.map(post => tile(post, selected, showClient)).join("")}</div></section>`;
    }).join("");
    const n = selected.size;
    return `<div class="ap-top"><p><strong>${list.length}</strong> ${list.length === 1 ? "arte esperando" : "artes esperando"} aprovação</p>
        <button type="button" class="ap-btn ap-soft" data-ap-all>${n === ready.length && n ? "Desmarcar todas" : "Marcar todas"}</button></div>
      <p class="ap-help">Toque na arte para ver grande. Marque as que estão boas e aprove de uma vez.</p>
      ${groups}
      <div class="ap-bar" ${n ? "" : "hidden"}><span><strong>${n}</strong> ${n === 1 ? "marcada" : "marcadas"}</span><button type="button" class="ap-btn ap-ok" data-ap-go>✓ Aprovar ${n === 1 ? "esta" : "as " + n}</button></div>`;
  }

  // Cliques da grade. Devolve true quando mudou a seleção (quem chama desenha de novo).
  function toggle(target, posts, selected) {
    const ready = posts.filter(post => canApprove(post));
    const flip = keys => { const all = keys.length > 0 && keys.every(key => selected.has(key)); keys.forEach(key => all ? selected.delete(key) : selected.add(key)); return true; };
    const pick = target.closest("[data-ap-pick]");
    if (pick) { pick.checked ? selected.add(pick.dataset.apPick) : selected.delete(pick.dataset.apPick); return true; }
    const week = target.closest("[data-ap-week]");
    if (week) return flip(ready.filter(post => { const d = dayKey(post.scheduledFor); return (d ? weekStart(d) : "") === week.dataset.apWeek; }).map(keyOf));
    if (target.closest("[data-ap-all]")) return flip(ready.map(keyOf));
    return false;
  }

  // Manda em lotes de 40. send(lote) devolve { approved, skipped }.
  async function approve(items, send, onStep = () => {}) {
    const total = { approved: 0, skipped: 0 };
    for (let i = 0; i < items.length; i += 40) {
      const out = await send(items.slice(i, i + 40));
      total.approved += Number(out?.approved || 0); total.skipped += Number(out?.skipped || 0);
      onStep(Math.min(items.length, i + 40), items.length);
    }
    return total;
  }

  function question(n) {
    return n === 1 ? "Aprovar esta arte? Ela sai no Instagram no dia e hora marcados."
      : `Aprovar ${n} artes? Cada uma sai no Instagram no dia e hora marcados.\n\nDá para cancelar depois, uma por uma, antes do horário.`;
  }

  // Faixa dos próximos 7 dias: imagem e situação de cada dia.
  function week(posts, { today = SP.format(new Date()), days = 7 } = {}) {
    const open = posts.filter(post => image(post) && !["expired", "cancelled", "failed"].includes(String(post.status || "")) && !["rejected"].includes(String(post.approvalStatus || "")) && post.hiddenFromPanel !== true);
    return Array.from({ length: days }, (_, i) => addDays(today, i)).map(key => {
      const list = open.filter(post => dayKey(post.scheduledFor) === key).sort(byDate);
      const waiting = list.some(post => String(post.approvalStatus) === "pending");
      return { key, posts: list, image: list.length ? image(list[0]) : "", state: !list.length ? "empty" : waiting ? "wait" : "ok",
        label: (key === today ? "Hoje" : WEEKDAY.format(noon(key)).replace(".", "")), day: Number(key.slice(8)) };
    });
  }
  function weekHtml(posts, options = {}) {
    const names = { empty: "sem arte", wait: "para aprovar", ok: "aprovado" };
    return `<div class="ap-days">${week(posts, options).map(d => `<div class="ap-day is-${d.state}" title="${esc(names[d.state])}"><span class="ap-day-name">${esc(d.label)}</span>
      <span class="ap-day-img">${d.image ? `<img src="${esc(d.image)}" alt="" loading="lazy" decoding="async">` : "–"}</span><span class="ap-day-state">${d.state === "ok" ? "✓" : d.state === "wait" ? "!" : ""}</span></div>`).join("")}</div>`;
  }

  return { canApprove, grid, toggle, approve, question, week, weekHtml, keyOf, image, format, dayKey, FORMAT };
})();
