// Master: cartões dos clientes no início e aprovação em grade nas Postagens (01/01/2027).
// Usa `state`, `$`, `api`, `escapeHtml`, `brandMark` etc. do app.js, só na hora de desenhar.
const openPost = post => ["ready", "scheduled", "publishing"].includes(String(post.status || "")) && String(post.approvalStatus || "") !== "rejected" && post.hiddenFromPanel !== true;
const HOME_SKIP = new Set(["ragnar-one", "globalplay-streaming", "global-play-streaming", "demo-cafe"]);
const masterPicked = new Set();
let masterPending = [];
let masterTab = "aprovar";

function renderHomeClients() {
  const box = document.getElementById("home-clients");
  if (!box) return;
  const posts = Array.isArray(state.postLedger?.posts) ? state.postLedger.posts : [];
  const down = new Set(state.instagramDown || []);
  const clients = (state.clients || []).filter(client => client.status === "online" && !HOME_SKIP.has(client.id));
  box.hidden = !clients.length;
  const cards = clients.map(client => {
    const mine = posts.filter(post => post.clientId === client.id && openPost(post) && Date.parse(post.scheduledFor || "") > Date.now());
    const waiting = mine.filter(post => String(post.approvalStatus) === "pending").length;
    const last = mine.map(post => NexusAprovar.dayKey(post.scheduledFor)).sort().pop() || "";
    return { client, mine, waiting, last, down: down.has(client.id), score: (down.has(client.id) ? 4 : 0) + (waiting ? 2 : 0) + (mine.length ? 0 : 1) };
  }).sort((a, b) => b.score - a.score || a.client.name.localeCompare(b.client.name, "pt-BR"));
  box.innerHTML = `<h2>Seus clientes</h2><div class="home-clients-grid">${cards.map(({ client, mine, waiting, last, down }) => `
    <div class="hc-card" role="button" tabindex="0" data-home-client="${escapeHtml(client.id)}" style="${brandStripe(client.brand)}">
      <div class="hc-head">${brandMark(client.brand, client.name)}<div><strong>${escapeHtml(client.name)}</strong><small>${escapeHtml(client.instagram || "")}</small></div></div>
      ${NexusAprovar.weekHtml(mine)}
      <div class="hc-foot">${down ? '<span class="hc-pill bad">Instagram desconectado</span>' : ""}
        ${waiting ? `<span class="hc-pill wait">${waiting} para aprovar</span>` : mine.length ? '<span class="hc-pill ok">Tudo aprovado</span>' : ""}
        <span class="hc-pill">${last ? "Tem post até " + last.slice(8) + "/" + last.slice(5, 7) : "Sem post marcado"}</span></div>
    </div>`).join("")}</div>`;
}

const POST_TABS = [["aprovar", "Para aprovar"], ["agendados", "Aprovados"], ["publicados", "Publicados"], ["todos", "Todos"]];
function postTabOf(post) {
  if (String(post.status || "") === "published") return "publicados";
  if (!openPost(post)) return "";
  return String(post.approvalStatus) === "approved" ? "agendados" : "aprovar";
}
// Recebe a lista já filtrada por cliente, desenha as abas e devolve só os posts da aba aberta.
function renderPostTabs(posts) {
  const box = document.getElementById("post-tabs");
  if (!box) return posts;
  const count = key => key === "todos" ? posts.length : posts.filter(post => postTabOf(post) === key).length;
  box.innerHTML = POST_TABS.map(([key, label]) => `<button type="button" role="tab" aria-selected="${masterTab === key}" class="${masterTab === key ? "active" : ""}" data-post-tab="${key}">${label} (${count(key)})</button>`).join("");
  const list = masterTab === "todos" ? posts : posts.filter(post => postTabOf(post) === masterTab);
  const grid = masterTab === "aprovar";
  const area = document.getElementById("master-approve");
  area.hidden = !grid;
  document.getElementById("post-ledger-wrap").hidden = grid;
  masterPending = grid ? list : [];
  if (grid) area.innerHTML = list.length ? NexusAprovar.grid(list, masterPicked, { showClient: !state.postClientFilter })
    : '<p class="muted ap-none">Nada para aprovar agora. Tudo em dia.</p>';
  if (masterTab === "agendados") list.sort((a, b) => (Date.parse(a.scheduledFor || "") || 0) - (Date.parse(b.scheduledFor || "") || 0));
  return list;
}

async function approvePickedMaster(button) {
  const byClient = new Map();
  for (const key of masterPicked) {
    const cut = key.indexOf("|"), id = key.slice(0, cut);
    if (!byClient.has(id)) byClient.set(id, []);
    byClient.get(id).push(key.slice(cut + 1));
  }
  const nameOf = id => state.clients.find(client => client.id === id)?.name || id;
  const total = masterPicked.size;
  const perClient = [...byClient].map(([id, ids]) => `${nameOf(id)}: ${ids.length}`).join("\n");
  if (!total || !window.confirm(NexusAprovar.question(total) + "\n\n" + perClient)) return;
  button.disabled = true;
  let approved = 0, skipped = 0;
  try {
    for (const [clientId, ids] of byClient) {
      await NexusAprovar.approve(ids, async part => {
        const out = await api("/api/master/posts/approve-many", { method: "POST", body: JSON.stringify({ clientId, ids: part }) });
        approved += Number(out.approved || 0); skipped += Number(out.skipped || 0);
        button.textContent = `Aprovando ${approved + skipped} de ${total}…`;
        return out;
      });
    }
    masterPicked.clear();
    window.alert(`${approved} ${approved === 1 ? "arte aprovada" : "artes aprovadas"}.` + (skipped ? `\n${skipped} de fora: confira uma por uma.` : ""));
  } catch (error) {
    console.error(error);
    window.alert(`Parou no meio: ${approved} aprovadas. Tente de novo para aprovar o resto.`);
  }
  await loadPostLedger();
}

function openMasterPost(key) {
  const post = masterPending.find(item => NexusAprovar.keyOf(item) === key);
  if (!post) return;
  let box = document.getElementById("post-dialog");
  if (!box) { box = document.createElement("dialog"); box.id = "post-dialog"; box.className = "ap-dialog"; document.body.append(box); }
  const ids = `data-client-id="${escapeHtml(post.clientId)}" data-post-id="${escapeHtml(post.id)}"`;
  const safe = url => /^https:\/\//i.test(String(url || "")) ? String(url) : "";
  const video = safe(post.formatBuild?.videoUrl);
  const cards = (post.formatBuild?.carouselUrls || []).map(safe).filter(Boolean);
  const media = video ? `<video src="${escapeHtml(video)}" controls playsinline preload="metadata"></video>`
    : (cards.length ? cards : [NexusAprovar.image(post)]).filter(Boolean).map(url => `<img src="${escapeHtml(url)}" alt="Arte do post">`).join("");
  box.innerHTML = `<button type="button" class="ap-dialog-close" data-dialog-close aria-label="Fechar">✕</button><div class="ap-media">${media}</div>
    <div class="ap-info"><strong>${escapeHtml(post.clientName || post.clientId)} · ${escapeHtml(NexusAprovar.FORMAT[NexusAprovar.format(post)])}</strong>
    <p>${formatPostDate(post.scheduledFor)}</p>${post.caption ? `<p class="ap-caption">${escapeHtml(post.caption)}</p>` : ""}
    <div class="post-decision"><button type="button" class="post-approve" data-post-decision="approved" ${ids}>✓ Aprovar</button><button type="button" class="post-reject" data-post-decision="rejected" ${ids}>✕ Recusar</button><button type="button" class="post-delete" data-post-delete ${ids}>Excluir</button></div></div>`;
  box.showModal();
}

function openHomeClient(clientId) {
  state.postClientFilter = clientId;
  masterTab = (state.postLedger?.posts || []).some(post => post.clientId === clientId && openPost(post) && String(post.approvalStatus) === "pending") ? "aprovar" : "agendados";
  showView("posts");
  renderPostLedger();
  window.scrollTo(0, 0);
}
document.addEventListener("keydown", event => {
  const card = event.key === "Enter" || event.key === " " ? event.target.closest?.("[data-home-client]") : null;
  if (card) { event.preventDefault(); openHomeClient(card.dataset.homeClient); }
});
document.addEventListener("click", event => {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;
  const card = target.closest("[data-home-client]");
  if (card) { openHomeClient(card.dataset.homeClient); return; }
  const tab = target.closest("[data-post-tab]");
  if (tab) { masterTab = tab.dataset.postTab; renderPostLedger(); return; }
  if (target.closest("[data-dialog-close]") || target.id === "post-dialog") { document.getElementById("post-dialog").close(); return; }
  const open = target.closest("#master-approve [data-ap-open]");
  if (open) { openMasterPost(open.dataset.apOpen); return; }
  const go = target.closest("#master-approve [data-ap-go]");
  if (go) { approvePickedMaster(go); return; }
  if (target.closest("#master-approve") && NexusAprovar.toggle(target, masterPending, masterPicked)) renderPostLedger();
});
