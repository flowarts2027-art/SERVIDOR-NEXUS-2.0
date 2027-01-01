import { recaptionTextArts } from "./text-art-captions.js";
import { clientWhatsapp } from "./client-approval-notify.js";
import { clientGroup, isFixedGroupMember } from "./clients.js";
import { ensureGroupClients, groupChoice, groupNiche, savedGroups } from "./client-groups.js";
import { accessMessage } from "./client-access.js";
import { brandBadge, inheritBrandWord, masterBrandBadges } from "./client-identity.js";
import {
  masterCredentialsValid,
  createMasterSession,
  createPortalSession,
  portalSessionCookie,
  resolveMasterSession,
  deleteMasterSession,
  masterSessionCookie,
  clearMasterSessionCookie,
  upsertPortalUser,
  generatePortalPassword,
  portalUsernameOf,
  portalUsernameTaken,
  loginRateLimitStatus,
  recordLoginFailure,
  clearLoginFailures
} from "./auth.js";
import { listClients, getClient, upsertClient } from "./clients.js";
import { clientScreenName } from "./client-display.js";
import { getMasterInstagramSummary, saveMasterInstagramConfig, connectInstagramWithToken, startInstagramOAuth } from "./instagram.js";
import { agentCoreDashboard, agentCoreClientView, saveAgentCoreConfig, queueManualAgentRun } from "./agent-core.js";
import { masterLeadSummary } from "./leads.js";
import { instagramCredentialStatus } from "./instagram-credentials.js";
import { addDirective, createCampaign, masterWorkspace, updateCampaign } from "./master-workspace.js";
import { handleMasterOpenAI } from "./master-openai.js";
import { approvePosts, decidePost, deletePostFromPanel } from "./posts.js";
import { rescheduleMissedToday } from "./reschedule-today.js";
import { createCarouselTest, carouselTestStatus, stepCarouselTest } from "./format-builder.js";
import { commentAutoReplyStatus } from "./comment-autoreply.js";
import { runGiftInboxForClient } from "./gift-dm.js";
import { newManagedClientConfig } from "./client-create.js";
import { handleMasterSignups } from "./signup.js";
import { handleUpgradesMaster } from "./upgrades.js";

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...headers
    }
  });
}

function redirect(location, headers = {}) {
  return new Response(null, {
    status: 303,
    headers: {
      location,
      "cache-control": "no-store",
      ...headers
    }
  });
}

function parseJson(raw, fallback = {}) {
  try {
    const value = JSON.parse(String(raw || ""));
    return value && typeof value === "object" ? value : fallback;
  } catch {
    return fallback;
  }
}

function slug(value) {
  return String(value || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function masterClientView(client) {
  if (!client) return null;
  const config = client.config && typeof client.config === "object" ? client.config : {};
  return {
    id: client.id,
    name: clientScreenName(client),
    niche: client.niche,
    instagram: client.instagram,
    status: client.status,
    theme: config.theme || "nexus",
    primaryColor: config.primaryColor || "#22c55e",
    secondaryColor: config.secondaryColor || "#050807",
    odin: config.odin !== false,
    postTimes: [],
    adaptiveTiming: true,
    leads: config.leads && typeof config.leads === "object" ? config.leads : { total:0, hot:0, warm:0, cold:0 },
    usage: { openaiPercent: Number(config.usage?.openaiPercent || 0) },
    openaiDailyTokenLimit: Number(config.openaiDailyTokenLimit || 30000),
    // 28/11/2026: mostra só se o cliente tem número para o aviso de arte (nunca o número em si).
    hasWhatsapp: Boolean(clientWhatsapp(config)),
    vendor: clientGroup(client)?.vendor || "",
    vendorLabel: clientGroup(client)?.vendorLabel || "Vendedor",
    group: clientGroup(client)?.id || "",
    groupFixed: isFixedGroupMember(client.id),
    aiMode: client.id === "ragnar-one" ? "own-key" : "shared",
    aiMonthlyImageLimit: Number(config.aiMonthlyImageLimit || 0),
    aiImagesUsed: Number(config.aiImagesUsed || 0),
    managedInfrastructure: true,
    onboarding: {
      instagram: Boolean(config.onboarding?.instagram),
      creativeProfile: Boolean(config.onboarding?.creativeProfile),
      supportRequested: Boolean(config.onboarding?.supportRequested)
    },
    setupMode: config.setupMode || "ready",
    postingProfile: config.postingProfile && typeof config.postingProfile === "object" ? config.postingProfile : {},
    agentProfile: config.agentProfile && typeof config.agentProfile === "object" ? config.agentProfile : {},
    agentCore: config.agentCore && typeof config.agentCore === "object" ? config.agentCore : {},
    ownerAccount: Boolean(config.ownerAccount),
    integrationState: {
      github: "connected",
      cloudflare: "connected",
      openai: "configured",
      meta: config.integrationState?.meta || "pending"
    },
    runtime: "cloudflare",
    infrastructure: "Cloudflare",
    openaiKeySource: client.id === "ragnar-one" ? "ragnar-exclusive" : "shared"
  };
}

export function masterLoginPage(error = false, action = "/master-login") {
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#104d34">
<title>NEXUS AI · Master</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:wght@400;700&display=swap">
<style>
/* Login do Master: verde e branco, em linha com a marca NEXUS. */
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:linear-gradient(160deg,#e8f8ee 0%,#f7fdf9 100%);font-family:"Atkinson Hyperlegible",system-ui,Arial,sans-serif;color:#1D2633;font-size:18px;line-height:1.6}
.card{width:min(440px,92vw);padding:32px;border-radius:20px;background:#ffffff;box-shadow:0 24px 70px rgba(5,12,30,.45)}
.brand{display:flex;align-items:center;gap:14px;margin-bottom:22px}.brand img{width:52px;height:52px}.brand strong{display:block;font-size:21px;color:#104d34}.brand small{color:#3F4B5C;letter-spacing:.06em}
h1{font-size:28px;margin:0 0 6px;color:#104d34}.muted{color:#3F4B5C;margin:0 0 18px;font-size:16px}
label{display:grid;gap:6px;margin:14px 0;color:#1D2633;font-size:16px;font-weight:700}input{width:100%;padding:14px;border-radius:10px;border:1.5px solid #B9B09E;background:#fff;color:#1D2633;font:inherit;outline:none}input:focus{border-color:#168c54;box-shadow:0 0 0 3px #e4f6eb}
button{width:100%;margin-top:12px;padding:15px;border:0;border-radius:10px;background:#168c54;color:#fff;font:inherit;font-weight:700;cursor:pointer}button:hover{background:#0d7042}
.check{display:flex;align-items:center;gap:10px;font-size:16px;font-weight:400;color:#1D2633}.check input{width:22px;height:22px;padding:0;accent-color:#168c54}
.error{min-height:20px;margin-top:12px;color:#A11D12;font-size:15px}.secure{margin-top:18px;padding-top:14px;border-top:1px solid #D9D2C3;color:#3F4B5C;font-size:14px;text-align:center}
</style>
</head>
<body><main class="card">
<div class="brand"><img src="/assets/nexus-mark-green.png" alt=""><div><strong>NEXUS AI</strong><small>SERVIDOR NEXUS</small></div></div>
<h1>Acesso administrativo</h1><p class="muted">Área exclusiva do administrador NEXUS.</p>
<form method="post" action="${action}">
<label>Usuário<input name="username" autocomplete="username" required></label>
<label>Senha<input name="password" type="password" autocomplete="current-password" required></label>
<label class="check"><input id="remember" type="checkbox"> Lembrar a senha neste computador</label>
<button type="submit">Entrar no Master</button>
<div class="error">${error ? "Usuário ou senha inválidos." : ""}</div>
</form><div class="secure">Sessão administrativa protegida · Cloudflare D1</div>
</main>
<script>
// Lembrar a senha: guarda no gerenciador de senhas do navegador (não no NEXUS) e preenche na próxima vez.
(function () {
  var form = document.querySelector("form"), remember = document.getElementById("remember");
  try { remember.checked = localStorage.getItem("nexusMasterRemember") === "1"; } catch (e) {}
  if (window.PasswordCredential && navigator.credentials && navigator.credentials.get) {
    navigator.credentials.get({ password: true, mediation: "optional" }).then(function (cred) {
      if (cred && cred.type === "password" && cred.password && !form.elements.password.value) {
        form.elements.username.value = cred.id;
        form.elements.password.value = cred.password;
        remember.checked = true;
      }
    }).catch(function () {});
  }
  form.addEventListener("submit", function (event) {
    try { localStorage.setItem("nexusMasterRemember", remember.checked ? "1" : "0"); } catch (e) {}
    if (!remember.checked || !window.PasswordCredential || !navigator.credentials || !navigator.credentials.store) return;
    event.preventDefault();
    var sent = false;
    var go = function () { if (!sent) { sent = true; form.submit(); } };
    navigator.credentials.store(new PasswordCredential({ id: form.elements.username.value, password: form.elements.password.value, name: "NEXUS Master" })).then(go, go);
    setTimeout(go, 1500);
  });
})();
</script>
</body></html>`;
}

const USERNAME_TAKEN = { error: "portal_username_taken", message: "Este usuário já existe. Escolha outro." };

// Campo Grupo do Novo cliente e do Acesso.
async function readGroupField(env, body) {
  try {
    return { group: groupChoice(body, await savedGroups(env)) };
  } catch (error) {
    const code = String(error?.message || error);
    return { error: { error: code, message: code === "group_invalid" ? "Escolha um grupo da lista." : "Escreva o nome da vendedora ou do vendedor, só com letras." } };
  }
}

async function asset(env, request, pathname) {
  if (!env.ASSETS) return new Response("Static assets binding unavailable", { status: 503 });
  const target = new URL(request.url);
  // The asset binding canonicalizes /index.html to /. Fetch the canonical
  // asset directly so that redirect never sends the browser back to login.
  target.pathname = pathname === "/index.html" ? "/" : pathname;
  target.search = "";
  return env.ASSETS.fetch(new Request(target.toString(), request));
}

async function requireMaster(request, env) {
  return Boolean(await resolveMasterSession(env, request));
}

async function allSupportTickets(env) {
  const clients = (await listClients(env)).slice(0, 50);
  const chunks = await Promise.all(clients.map(client =>
    env.DB.prepare(
      `SELECT id, client_id, status, subject, payload_json, created_at, updated_at
       FROM support_tickets
       WHERE client_id = ?1
       ORDER BY created_at DESC
       LIMIT 40`
    ).bind(client.id).all()
  ));
  const rows = chunks.flatMap(result => result?.results || [])
    .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))
    .slice(0, 200);
  const artes = await artesDosPedidos(env, rows);
  return rows
    .map(row => ({
      ...parseJson(row.payload_json, {}),
      ...artes.get(row.id),
      costUsd: Math.max(Number(row.cost_usd || 0), Number(parseJson(row.payload_json, {}).mediaGeneration?.costUsd || 0)),
      id: row.id,
      clientId: row.client_id,
      clientName: clientScreenName(clients.find(client => client.id === row.client_id)) || String(row.client_id),
      // "open" (gravado pelos pedidos de correção) é um chamado novo para a tela.
      status: ["new", "read", "resolved"].includes(row.status) ? row.status : "new",
      subject: row.subject || "",
      createdAt: row.created_at || null,
      updatedAt: row.updated_at || null
    }));
}

// Pedido de correção (11/12/2026): o Master mostra a arte que o cliente pediu para corrigir e a nova, se já tiver.
// Os pedidos antigos não guardavam a imagem: ela é lida do post (blockedRevisionMedia = arte reprovada).
// Último recurso (01/01/2027): procura no armazenamento a imagem do post cujo endereço se perdeu.
async function arteGuardada(env, clientId, postId) {
  try {
    const found = await env.MEDIA.list({ prefix: `posts/${clientId}/${postId}/`, limit: 20 });
    const key = (found?.objects || []).map(item => String(item.key)).filter(item => /\.(jpe?g|png|webp)$/i.test(item)).sort()[0];
    return key ? "/media/" + key.split("/").map(encodeURIComponent).join("/") : "";
  } catch { return ""; }
}

export async function artesDosPedidos(env, rows) {
  const mapa = new Map();
  const comPost = rows.map(row => ({ row, p: parseJson(row.payload_json, {}) })).filter(({ p }) => p.postId);
  await Promise.all(comPost.map(async ({ row, p }) => {
    let post = null;
    try {
      post = await env.DB.prepare(
        "SELECT payload_json, image_object_key, status FROM post_ledger WHERE id = ?1 AND client_id = ?2 LIMIT 1"
      ).bind(String(p.postId), row.client_id).first();
    } catch { post = null; }
    const pp = parseJson(post?.payload_json, {});
    const atual = String(pp.imageUrl || pp.publicImageUrl || "");
    const pedida = String(p.imageUrl || pp.blockedRevisionMedia || "") || (atual ? "" : await arteGuardada(env, row.client_id, String(p.postId)));
    mapa.set(row.id, {
      imageUrl: pedida,
      newImageUrl: atual && atual !== pedida ? atual : "",
      postStatus: post?.status || ""
    });
  }));
  return mapa;
}

// Marcar chamado como lido ou resolvido (botões da tela Notificações).
export async function updateSupportTicketStatus(env, ticketId, status) {
  if (!["new", "read", "resolved"].includes(String(status))) throw new Error("status_invalid");
  const result = await env.DB.prepare(
    "UPDATE support_tickets SET status = ?2, updated_at = CURRENT_TIMESTAMP WHERE id = ?1"
  ).bind(String(ticketId || ""), String(status)).run();
  if (!Number(result?.meta?.changes || 0)) throw new Error("ticket_not_found");
  return { ok: true, id: String(ticketId), status: String(status) };
}

const openFirst = row => ["ready", "scheduled", "publishing"].includes(row.status) && row.approval_status !== "rejected" ? 0 : 1;

async function allPosts(env) {
  const clients = (await listClients(env)).slice(0, 50);
  const chunks = await Promise.all(clients.map(client =>
    env.DB.prepare(
      `SELECT id, client_id, scheduled_for, scheduled_hour, status, approval_status,
              media_id, caption, image_object_key, error, cost_usd, payload_json,
              created_at, updated_at
       FROM post_ledger
       WHERE client_id = ?1
       ORDER BY CASE WHEN status IN ('ready','scheduled','publishing') AND COALESCE(approval_status,'') <> 'rejected' THEN 0 ELSE 1 END, updated_at DESC
       LIMIT 160`
    ).bind(client.id).all()
  ));
  return chunks.flatMap(result => result?.results || [])
    // Abertos primeiro (01/01/2027): com campanha de mês inteiro, o corte de 300 escondia post esperando aprovação.
    .sort((a, b) => openFirst(a) - openFirst(b) || String(b.updated_at || b.created_at || "").localeCompare(String(a.updated_at || a.created_at || "")))
    .slice(0, 900)
    .map(row => ({
      id: row.id,
      clientId: row.client_id,
      scheduledFor: row.scheduled_for || null,
      scheduledHour: row.scheduled_hour || "",
      status: row.status || "scheduled",
      approvalStatus: row.approval_status || "pending",
      mediaId: row.media_id || "",
      caption: row.caption || "",
      imageObjectKey: row.image_object_key || "",
      error: row.error || "",
      costUsd: Number(row.cost_usd || 0),
      ...parseJson(row.payload_json, {}),
      costUsd: Math.max(Number(row.cost_usd || 0), Number(parseJson(row.payload_json, {}).mediaGeneration?.costUsd || 0)),
      createdAt: row.created_at || null,
      updatedAt: row.updated_at || null
    }));
}

async function allExecutions(env) {
  const clients = (await listClients(env)).slice(0, 50);
  const chunks = await Promise.all(clients.map(client =>
    env.DB.prepare(
      `SELECT id, client_id, agent, status, detail_json, created_at
       FROM agent_executions
       WHERE client_id = ?1
       ORDER BY created_at DESC
       LIMIT 80`
    ).bind(client.id).all()
  ));
  return chunks.flatMap(result => result?.results || [])
    .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))
    .slice(0, 240)
    .map(row => ({
      id: row.id,
      clientId: row.client_id,
      agent: row.agent,
      status: row.status,
      ...parseJson(row.detail_json, {}),
      createdAt: row.created_at || null
    }));
}

async function tokenUsage(env) {
  const clients = (await listClients(env)).slice(0, 50);
  const chunks = await Promise.all(clients.map(client =>
    env.DB.prepare(
      `SELECT client_id, day_key, input_tokens, output_tokens, used_tokens, calls, last_model, updated_at
       FROM token_usage
       WHERE client_id = ?1
       ORDER BY day_key DESC
       LIMIT 31`
    ).bind(client.id).all()
  ));
  return chunks.flatMap(result => result?.results || [])
    .sort((a, b) => String(b.day_key || "").localeCompare(String(a.day_key || "")))
    .map(row => ({
      clientId: row.client_id,
      dayKey: row.day_key,
      inputTokens: Number(row.input_tokens || 0),
      outputTokens: Number(row.output_tokens || 0),
      usedTokens: Number(row.used_tokens || 0),
      calls: Number(row.calls || 0),
      lastModel: row.last_model || null,
      updatedAt: row.updated_at || null
    }));
}

export async function handleMaster(request, env, url) {
  if ((url.pathname === "/master" || url.pathname === "/master/" || url.pathname === "/index.html")
      && request.method === "GET") {
    if (!await requireMaster(request, env)) {
      return redirect("/api/master/access");
    }
    const original = await asset(env, request, "/index.html");
    if (!original.ok || !String(original.headers.get("content-type") || "").includes("text/html")) return original;
    const banner = `<aside id="nexus-error-alert" style="position:fixed;right:12px;bottom:12px;z-index:2147483000;background:#7f1d1d;color:white;padding:12px;border-radius:10px;box-shadow:0 4px 20px #0008;display:none;max-width:280px;font:600 14px system-ui"><a href="/api/master/error-center" style="color:white;text-decoration:underline">⚠ Erros no Nexus — abrir diagnóstico</a></aside><script>(function(){const el=document.getElementById("nexus-error-alert");async function check(){try{const r=await fetch("/api/master/error-center/data",{credentials:"same-origin",cache:"no-store"});if(!r.ok){el.style.display="block";return}const d=await r.json();el.style.display=(d.error||d.posts?.length||d.jobs?.length)?"block":"none";}catch(e){el.style.display="block"}}check();setInterval(check,60000)})();</script>`;
    const html = (await original.text()).replace(/<\/body>/i, banner + "</body>");
    const headers = new Headers(original.headers);
    headers.delete("content-length");
    headers.set("cache-control", "no-store");
    return new Response(html, { status: original.status, headers });
  }

  if (url.pathname === "/master-login" && request.method === "POST") {
    const form = await request.formData().catch(() => null);
    const username = String(form?.get("username") || "").trim();
    const password = String(form?.get("password") || "");

    // Auditoria 27/11/2026: a trava vem antes de conferir a senha.
    const rate = await loginRateLimitStatus(env, request, "login").catch(() => ({
      allowed: true,
      retryAfter: 0,
      remaining: 0,
      degraded: true
    }));
    if (!rate.allowed) {
      return new Response(masterLoginPage(true), {
        status: 429,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
          "retry-after": String(rate.retryAfter)
        }
      });
    }

    if (await masterCredentialsValid(env, username, password)) {
      await clearLoginFailures(env, request, "login").catch(() => {});
      const session = await createMasterSession(env);
      return redirect("/master", { "set-cookie": masterSessionCookie(session.token) });
    }

    await recordLoginFailure(env, request, "login");
    return new Response(masterLoginPage(true), {
      status: 401,
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }
    });
  }

  if (url.pathname === "/api/master/desktop-login" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const username = String(body?.username || "").trim();
    const password = String(body?.password || "");

    // Auditoria 27/11/2026: a trava vem antes de conferir a senha (com o D1 fora do ar, segue liberado).
    const rate = await loginRateLimitStatus(env, request, "login").catch(() => ({ allowed: true, retryAfter: 0 }));
    if (!rate.allowed) {
      return json(
        { ok: false, error: "too_many_login_attempts", retryAfter: rate.retryAfter },
        429,
        { "retry-after": String(rate.retryAfter) }
      );
    }

    if (await masterCredentialsValid(env, username, password)) {
      await clearLoginFailures(env, request, "login").catch(() => {});
      const session = await createMasterSession(env);
      return json({
        ok: true,
        token: session.token,
        expiresAt: session.expiresAt,
        consolePath: "/api/master/console"
      }, 200);
    }

    await recordLoginFailure(env, request, "login").catch(() => {});
    return json({ ok: false, error: "invalid_credentials" }, 401);
  }

  if (url.pathname === "/master-logout" && request.method === "POST") {
    await deleteMasterSession(env, request).catch(() => {});
    return json({ ok: true }, 200, { "set-cookie": clearMasterSessionCookie() });
  }

  if (url.pathname === "/api/master/access" && request.method === "GET") {
    return new Response(masterLoginPage(false, "/api/master/access"), {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store, no-cache, must-revalidate",
        "pragma": "no-cache"
      }
    });
  }

  if (url.pathname === "/api/master/access" && request.method === "POST") {
    const form = await request.formData().catch(() => null);
    const username = String(form?.get("username") || "").trim();
    const password = String(form?.get("password") || "");

    // Auditoria 27/11/2026: a trava vem antes de conferir a senha.
    const rate = await loginRateLimitStatus(env, request, "login").catch(() => ({
      allowed: true,
      retryAfter: 0,
      remaining: 0,
      degraded: true
    }));
    if (!rate.allowed) {
      return new Response(masterLoginPage(true, "/api/master/access"), {
        status: 429,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store, no-cache, must-revalidate",
          "pragma": "no-cache",
          "retry-after": String(rate.retryAfter)
        }
      });
    }

    if (await masterCredentialsValid(env, username, password)) {
      await clearLoginFailures(env, request, "login").catch(() => {});
      const session = await createMasterSession(env);
      return redirect("/api/master/console", { "set-cookie": masterSessionCookie(session.token) });
    }

    await recordLoginFailure(env, request, "login").catch(() => {});
    return new Response(masterLoginPage(true, "/api/master/access"), {
      status: 401,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store, no-cache, must-revalidate",
        "pragma": "no-cache"
      }
    });
  }

  if (url.pathname === "/api/master/console" && request.method === "GET") {
    if (!await requireMaster(request, env)) {
      return redirect("/api/master/access");
    }
    return asset(env, request, "/index.html");
  }

  if (url.pathname === "/api/master/diagnostic" && request.method === "GET") {
    let d1Ready = false;
    let masterUsers = 0;
    try {
      const health = await env.DB.prepare("SELECT 1 AS ok").first();
      d1Ready = Number(health?.ok || 0) === 1;
      await env.DB.prepare(
        `CREATE TABLE IF NOT EXISTS master_users (
          username TEXT PRIMARY KEY COLLATE NOCASE,
          password_algo TEXT NOT NULL DEFAULT 'hmac-sha256-v1',
          password_salt TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )`
      ).run();
      const count = await env.DB.prepare("SELECT COUNT(*) AS count FROM master_users").first();
      masterUsers = Number(count?.count || 0);
    } catch {}
    return json({
      ok: d1Ready,
      runtime: "cloudflare-workers",
      service: "Servidor Nexus",
      d1Ready,
      masterUsers,
      canonicalMasterConfigured: Boolean(env.NEXUS_ADMIN_USERNAME && env.NEXUS_ADMIN_PASSWORD),
      canonicalMasterUsername: String(env.NEXUS_ADMIN_USERNAME || "").trim() || null,
      legacyMasterConfigured: Boolean(env.ADMIN_USERNAME && env.ADMIN_PASSWORD),
      legacyMasterUsername: String(env.ADMIN_USERNAME || "").trim() || null,
      nexusSecretConfigured: Boolean(env.NEXUS_SECRET_KEY)
    }, d1Ready ? 200 : 503);
  }

  if (url.pathname === "/api/master/self-test" && request.method === "GET") {
    const configured = Boolean(env.NEXUS_ADMIN_USERNAME && env.NEXUS_ADMIN_PASSWORD && env.NEXUS_SECRET_KEY);
    let credentialsValid = false;
    let sessionCreated = false;
    let sessionResolved = false;
    let error = "";

    if (configured) {
      try {
        credentialsValid = await masterCredentialsValid(
          env,
          String(env.NEXUS_ADMIN_USERNAME || ""),
          String(env.NEXUS_ADMIN_PASSWORD || "")
        );

        if (credentialsValid) {
          const session = await createMasterSession(env);
          sessionCreated = Boolean(session?.token);

          if (sessionCreated) {
            const probe = new Request(request.url, {
              method: "GET",
              headers: {
                cookie: "nexus_master=" + encodeURIComponent(session.token)
              }
            });
            sessionResolved = Boolean(await resolveMasterSession(env, probe));
            await deleteMasterSession(env, probe).catch(() => {});
          }
        }
      } catch (caught) {
        error = caught instanceof Error ? caught.message : String(caught);
      }
    }

    return json({
      ok: configured && credentialsValid && sessionCreated && sessionResolved,
      runtime: "cloudflare-workers",
      configured,
      credentialsValid,
      sessionCreated,
      sessionResolved,
      assetsBound: Boolean(env.ASSETS),
      databaseBound: Boolean(env.DB),
      error: error || null
    }, configured && credentialsValid && sessionCreated && sessionResolved ? 200 : 503);
  }

  const protectedApi =
    url.pathname === "/api/clients"
    || url.pathname.startsWith("/api/clients/")
    || url.pathname.startsWith("/api/master/")
    || url.pathname === "/api/system/status"
    || url.pathname.startsWith("/api/migration/");

  if (!protectedApi) return null;
  if (!await requireMaster(request, env)) return json({ error: "unauthorized" }, 401);

  const signupResponse = await handleMasterSignups(request, env, url);
  if (signupResponse) return signupResponse;
  const upgradeResponse = await handleUpgradesMaster(request, env, url);
  if (upgradeResponse) return upgradeResponse;

  const openaiResponse = await handleMasterOpenAI(request, env, url);
  if (openaiResponse) return openaiResponse;

  if (url.pathname === "/api/master/workspace" && request.method === "GET") {
    const clientId=String(url.searchParams.get("clientId")||"").trim();
    if(!clientId)return json({error:"client_id_required"},400);
    return json(await masterWorkspace(env,clientId));
  }

  if (url.pathname === "/api/master/directives" && request.method === "POST") {
    const body=await request.json().catch(()=>({}));
    const clientId=String(body.clientId||"").trim();
    if(!clientId)return json({error:"client_id_required"},400);
    return json({ok:true,directive:await addDirective(env,clientId,body)},201);
  }

  if (url.pathname === "/api/master/campaigns" && request.method === "POST") {
    const form=await request.formData().catch(()=>null);
    const clientId=String(form?.get("clientId")||"").trim();
    if(!clientId)return json({error:"client_id_required"},400);
    const campaign=await createCampaign(env,clientId,{
      title:form?.get("title"),brief:form?.get("brief"),startDate:form?.get("startDate"),file:form?.get("creative")
    });
    return json({ok:true,campaign},201);
  }

  const campaignMatch=url.pathname.match(/^\/api\/master\/campaigns\/([^/]+)$/);
  if(campaignMatch && request.method === "PATCH") {
    const body=await request.json().catch(()=>({}));
    const clientId=String(body.clientId||"").trim();
    if(!clientId)return json({error:"client_id_required"},400);
    return json({ok:true,campaign:await updateCampaign(env,clientId,decodeURIComponent(campaignMatch[1]),body)});
  }

  if (url.pathname === "/api/system/status" && request.method === "GET") {
    const [clientCount, sessionCount, postCount] = await Promise.all([
      env.DB.prepare("SELECT COUNT(*) AS count FROM clients").first(),
      env.DB.prepare("SELECT COUNT(*) AS count FROM portal_sessions").first(),
      env.DB.prepare("SELECT COUNT(*) AS count FROM post_ledger").first()
    ]);
    return json({
      ok: true,
      service: "Servidor Nexus",
      runtime: "cloudflare-workers",
      migrationMode: false,
      sourceControl: "github",
      database: "d1",
      media: env.MEDIA ? "r2-bound" : "r2-unavailable",
      counts: {
        clients: Number(clientCount?.count || 0),
        portalSessions: Number(sessionCount?.count || 0),
        posts: Number(postCount?.count || 0)
      }
    });
  }

  if (url.pathname === "/api/clients" && request.method === "GET") {
    // Clientes arquivados (ex.: contas antigas de streaming) saem do painel.
    const includeArchived = url.searchParams.get("all") === "1";
    await ensureGroupClients(env).catch(error => console.error("group_clients_failed", String(error?.message || error)));
    const clients = (await listClients(env)).filter(client => includeArchived || String(client.status || "") !== "archived");
    const badges = await masterBrandBadges(env, clients).catch(() => ({}));
    return json(clients.map(client => ({ ...masterClientView(client), brand: badges[client.id] || brandBadge(null) })));
  }

  const assumeOpenMatch = url.pathname.match(/^\/api\/clients\/([^/]+)\/assume-open$/);
  if (assumeOpenMatch && request.method === "GET") {
    const clientId = decodeURIComponent(assumeOpenMatch[1]);
    if (!await getClient(env, clientId)) return json({ error: "client_not_found" }, 404);
    const session = await createPortalSession(env, clientId, { source: "master-assume-open" });
    // Mesmo endereço em que o Master está (domínio novo ou antigo): o login do cliente fica nesse endereço.
    return redirect("/portal?auth=1", { "set-cookie": portalSessionCookie(session.token) });
  }

  const assumeMatch = url.pathname.match(/^\/api\/clients\/([^/]+)\/assume$/);
  if (assumeMatch && request.method === "POST") {
    const clientId = decodeURIComponent(assumeMatch[1]);
    if (!await getClient(env, clientId)) return json({ error: "client_not_found" }, 404);
    const session = await createPortalSession(env, clientId, { source: "master-assume" });
    return json({ ok: true, entryPath: "/portal?auth=1" }, 200, {
      "set-cookie": portalSessionCookie(session.token)
    });
  }

  if (url.pathname === "/api/clients" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const id = slug(body.id || body.name || "cliente") || crypto.randomUUID();
    if (await getClient(env, id)) {
      return json({
        error: "client_already_exists",
        message: "Já existe um cliente com este identificador. Use outro nome ou ID."
      }, 409);
    }

    const groupField = await readGroupField(env, body);
    if (groupField.error) return json(groupField.error, 400);
    // Confere antes de criar: sem isso o cliente nascia sem login quando o acesso falhava.
    const username = slug(body.username || id).replace(/-/g, ".") || id;
    const password = String(body.password || "").trim() || generatePortalPassword();
    if (password.length < 8) return json({ error: "portal_password_too_short", message: "A senha precisa ter pelo menos 8 caracteres." }, 400);
    if (await portalUsernameTaken(env, username)) return json(USERNAME_TAKEN, 409);
    const config = newManagedClientConfig(id, body, groupField.group ? { group: groupField.group } : {});
    // @ do Instagram do cliente (opcional): o Master usa para o convite de testador da Meta.
    const instagramHandle = String(body.instagram || "").trim().replace(/^@+/, "").toLowerCase();
    if (instagramHandle && !/^[a-z0-9._]{1,30}$/.test(instagramHandle)) {
      return json({ error: "instagram_invalid", message: "O @ do Instagram está inválido. Use só letras, números, ponto e _." }, 400);
    }

    const client = await upsertClient(env, {
      id,
      name: String(body.name || "Novo cliente").trim(),
      niche: String(body.niche || (groupField.group && await groupNiche(env, groupField.group.id)) || "Outro").trim(),
      instagram: instagramHandle,
      status: "setup",
      config
    });

    await upsertPortalUser(env, id, username, password);
    if (groupField.group) await inheritBrandWord(env, client).catch(error => console.error("group_word_failed", String(error?.message || error)));
    const portalCredentials = {
      username,
      portalPath: "/",
      initialPassword: password,
      message: accessMessage({ name: clientScreenName(client), username, password })
    };

    return json({ client: masterClientView(client), portalCredentials }, 201);
  }

  // Botão Acesso da lista. A senha salva não pode ser lida: só sai aqui a que acabou de ser criada ou digitada.
  const accessMatch = url.pathname.match(/^\/api\/master\/clients\/([^/]+)\/access$/);
  if (accessMatch && (request.method === "GET" || request.method === "POST")) {
    const clientId = decodeURIComponent(accessMatch[1]);
    const client = await getClient(env, clientId);
    if (!client) return json({ error: "client_not_found" }, 404);
    const current = await portalUsernameOf(env, clientId);
    if (request.method === "GET") {
      return json({ ok: true, hasLogin: Boolean(current), username: current || (clientId === "ragnar-one" ? "ragnar.one" : clientId.replace(/-/g, ".")) });
    }
    const body = await request.json().catch(() => ({}));
    const username = String(body.username || "").trim();
    const typed = String(body.password || "").trim();
    if (!username) return json({ error: "username_required", message: "Escreva o usuário do painel." }, 400);
    if (typed && typed.length < 8) return json({ error: "portal_password_too_short", message: "A senha precisa ter pelo menos 8 caracteres." }, 400);
    if (current && !typed && body.resetPassword !== true) {
      return json({ error: "password_reset_required", message: "Este cliente já tem senha. Confirme a troca." }, 409);
    }
    if (username.toLowerCase() !== current.toLowerCase() && await portalUsernameTaken(env, username)) return json(USERNAME_TAKEN, 409);
    const password = typed || generatePortalPassword();
    await upsertPortalUser(env, clientId, username, password);
    return json({ ok: true, username, password, message: accessMessage({ name: clientScreenName(client), username, password }) });
  }

  const autoReplyStatusMatch = url.pathname.match(/^\/api\/master\/clients\/([^/]+)\/autoreply-status$/);
  if (autoReplyStatusMatch && request.method === "GET") {
    return json({ ok: true, ...(await commentAutoReplyStatus(env, decodeURIComponent(autoReplyStatusMatch[1]))) });
  }

  // Teste: lê o direct do brinde agora (o mesmo que o cron de 1 minuto faz) e mostra o resultado.
  const giftInboxMatch = url.pathname.match(/^\/api\/master\/clients\/([^/]+)\/gift-inbox-run$/);
  if (giftInboxMatch && request.method === "GET") {
    const clientId = decodeURIComponent(giftInboxMatch[1]);
    const client = await getClient(env, clientId);
    if (!client) return json({ error: "client_not_found" }, 404);
    const result = await runGiftInboxForClient(env, client, { now: new Date() }).catch(error => ({ error: String(error?.message || error).slice(0, 300) }));
    return json({ ok: true, result });
  }

  // Teste do token do GitHub usado para montar Reels (não mostra o token).
  if (url.pathname === "/api/master/github-check" && request.method === "GET") {
    const token = String(env.GITHUB_ACTIONS_TOKEN || env.GITHUB_TOKEN || "").trim();
    const repo = String(env.GITHUB_INGEST_REPOSITORY || "flowarts2027-art/SERVIDOR-NEXUS-2.0").trim();
    if (!token) return json({ ok: false, error: "token_missing", repo });
    const headers = { authorization: "Bearer " + token, accept: "application/vnd.github+json", "user-agent": "NEXUS-Check" };
    const who = await fetch("https://api.github.com/user", { headers }).then(async r => ({ status: r.status, login: (await r.json().catch(() => ({})))?.login || "" })).catch(e => ({ status: 0, error: String(e?.message || e) }));
    const repoRes = await fetch("https://api.github.com/repos/" + repo, { headers }).then(async r => { const b = await r.json().catch(() => ({})); return { status: r.status, permissions: b?.permissions || null }; }).catch(e => ({ status: 0, error: String(e?.message || e) }));
    return json({ ok: repoRes.status === 200, repo, tokenLength: token.length, tokenPrefix: token.slice(0, 11), user: who, repoAccess: repoRes });
  }

  // Zera a memória aprendida dos agentes de um cliente (termos, estratégia, pesquisa,
  // análises) e apaga rascunhos vencidos de perfis antigos. Configuração é mantida.
  const resetMemoryMatch = url.pathname.match(/^\/api\/master\/clients\/([^/]+)\/reset-agent-memory$/);
  if (resetMemoryMatch && request.method === "POST") {
    const clientId = decodeURIComponent(resetMemoryMatch[1]);
    if (!await getClient(env, clientId)) return json({ error: "client_not_found" }, 404);
    const state = await env.DB.prepare(
      "DELETE FROM nexus_state WHERE namespace = 'agent-core' AND item_key = 'state' AND client_id = ?1"
    ).bind(clientId).run();
    const oldDrafts = await env.DB.prepare(
      `DELETE FROM post_ledger WHERE client_id = ?1 AND status IN ('expired','cancelled')
         AND COALESCE(json_extract(CASE WHEN json_valid(payload_json) THEN payload_json ELSE '{}' END,'$.brandProfileVersion'),'') = ''`
    ).bind(clientId).run();
    const features = await env.DB.prepare(
      "DELETE FROM post_features WHERE client_id = ?1 AND post_id NOT IN (SELECT id FROM post_ledger WHERE client_id = ?1)"
    ).bind(clientId).run().catch(() => null);
    return json({
      ok: true,
      stateCleared: Number(state?.meta?.changes || 0) > 0,
      deletedOldDrafts: Number(oldDrafts?.meta?.changes || 0),
      deletedFeatures: Number(features?.meta?.changes || 0)
    });
  }

  // Posts aprovados que não saíram: distribui nos horários de hoje (o primeiro agora).
  const rescheduleTodayMatch = url.pathname.match(/^\/api\/master\/clients\/([^/]+)\/reschedule-today$/);
  if (rescheduleTodayMatch && request.method === "POST") {
    const clientId = decodeURIComponent(rescheduleTodayMatch[1]);
    if (!await getClient(env, clientId)) return json({ error: "client_not_found" }, 404);
    return json(await rescheduleMissedToday(env, clientId));
  }

  // Remove de vez as postagens que não foram publicadas (fila, falhas e vencidas)
  // e os trabalhos pendentes do cliente. Publicadas ficam como histórico.
  const clearPendingMatch = url.pathname.match(/^\/api\/master\/clients\/([^/]+)\/clear-pending-posts$/);
  if (clearPendingMatch && request.method === "POST") {
    const clientId = decodeURIComponent(clearPendingMatch[1]);
    if (!await getClient(env, clientId)) return json({ error: "client_not_found" }, 404);
    const posts = await env.DB.prepare(
      "DELETE FROM post_ledger WHERE client_id = ?1 AND COALESCE(status,'') <> 'published'"
    ).bind(clientId).run();
    const jobs = await env.DB.prepare(
      "DELETE FROM scheduled_jobs WHERE client_id = ?1 AND status IN ('scheduled','pending','queued')"
    ).bind(clientId).run().catch(() => null);
    return json({
      ok: true,
      deletedPosts: Number(posts?.meta?.changes || 0),
      deletedJobs: Number(jobs?.meta?.changes || 0)
    });
  }

  const clientMatch = url.pathname.match(/^\/api\/clients\/([^/]+)$/);
  if (clientMatch && request.method === "PATCH") {
    const clientId = decodeURIComponent(clientMatch[1]);
    const existing = await getClient(env, clientId);
    if (!existing) return json({ error: "not_found" }, 404);
    const body = await request.json().catch(() => ({}));
    const currentConfig = existing.config && typeof existing.config === "object" ? existing.config : {};
    if (Object.prototype.hasOwnProperty.call(body, "openaiDailyTokenLimit")) {
      const limit = Number(body.openaiDailyTokenLimit);
      if (!Number.isInteger(limit) || limit < 1000 || limit > 10000000) {
        return json({ error: "invalid_openai_daily_token_limit" }, 400);
      }
    }
    const nextConfig = { ...currentConfig };
    const configKeys = [
      "theme","primaryColor","secondaryColor","odin","postTimes","leads","usage",
      "openaiDailyTokenLimit",
      "onboarding","setupMode","postingProfile","agentProfile","agentCore","managedInfrastructure"
    ];
    for (const key of configKeys) {
      if (Object.prototype.hasOwnProperty.call(body, key)) nextConfig[key] = body[key];
    }
    if (Object.prototype.hasOwnProperty.call(body, "group")) {
      if (isFixedGroupMember(clientId)) {
        return json({ error: "group_fixed", message: "Este painel já é fixo no grupo. Não dá para trocar aqui." }, 409);
      }
      const groupField = await readGroupField(env, body);
      if (groupField.error) return json(groupField.error, 400);
      nextConfig.group = groupField.group;
      if (groupField.group) await inheritBrandWord(env, { ...existing, config: nextConfig }).catch(error => console.error("group_word_failed", String(error?.message || error)));
    }
    nextConfig.openaiKeySource = clientId === String(env.RAGNAR_CLIENT_ID || "ragnar-one")
      ? "ragnar-exclusive"
      : "shared";
    nextConfig.aiMode = clientId === String(env.RAGNAR_CLIENT_ID || "ragnar-one")
      ? "own-key"
      : "shared";

    const updated = await upsertClient(env, {
      ...existing,
      name: body.name ?? existing.name,
      niche: body.niche ?? existing.niche,
      instagram: body.instagram ?? existing.instagram,
      status: body.status ?? existing.status,
      config: nextConfig
    });
    return json(masterClientView(updated));
  }

  if (clientMatch && request.method === "DELETE") {
    const clientId = decodeURIComponent(clientMatch[1]);
    if (clientId === "ragnar-one" || clientId === "globalplay-streaming") {
      return json({ error: "protected_core_client" }, 409);
    }
    const result = await env.DB.prepare("DELETE FROM clients WHERE id = ?1").bind(clientId).run();
    return json({ ok: true, deleted: Number(result?.meta?.changes || 0) > 0 });
  }

  if (url.pathname === "/api/migration/portal-user" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    try {
      const record = await upsertPortalUser(env, body.clientId, body.username, body.password);
      return json({ ok: true, user: record }, 201);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : String(error) }, 400);
    }
  }

  if (url.pathname === "/api/master/support" && request.method === "GET") {
    return json({ ok: true, tickets: await allSupportTickets(env) });
  }

  const supportTicketMatch = url.pathname.match(/^\/api\/master\/support\/([^/]+)$/);
  if (supportTicketMatch && request.method === "PATCH") {
    const body = await request.json().catch(() => ({}));
    try {
      return json(await updateSupportTicketStatus(env, decodeURIComponent(supportTicketMatch[1]), body.status));
    } catch (error) {
      const code = String(error?.message || error);
      return json({ error: code }, code === "ticket_not_found" ? 404 : 400);
    }
  }

  const agentConfigMatch = url.pathname.match(/^\/api\/master\/agent-config\/([^/]+)$/);
  if (agentConfigMatch && request.method === "PATCH") {
    const clientId = decodeURIComponent(agentConfigMatch[1]);
    const client = await getClient(env, clientId);
    if (!client) return json({ error: "not_found" }, 404);

    const body = await request.json().catch(() => ({}));
    const currentConfig = client.config && typeof client.config === "object" ? client.config : {};
    const currentProfile = currentConfig.postingProfile && typeof currentConfig.postingProfile === "object"
      ? currentConfig.postingProfile
      : {};

    const postingProfile = body.postingProfile && typeof body.postingProfile === "object"
      ? { ...currentProfile, ...body.postingProfile }
      : currentProfile;

    const updated = await upsertClient(env, {
      ...client,
      config: {
        ...currentConfig,
        postTimes: [],
        adaptiveTiming: true,
        postingProfile
      }
    });

    return json({ ok: true, client: masterClientView(updated) });
  }

  // Carrossel de teste do agente de marketing (não publica).
  if (url.pathname === "/api/master/carousel-test" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const client = await getClient(env, String(body?.clientId || "").trim());
    if (!client) return json({ error: "client_not_found" }, 404);
    try {
      return json({ ok: true, test: await createCarouselTest(env, client, body) }, 201);
    } catch (error) {
      return json({ error: String(error?.message || error) }, 400);
    }
  }
  const carouselStepMatch = url.pathname.match(/^\/api\/master\/carousel-test\/([^/]+)\/(.+)\/step$/);
  if (carouselStepMatch && request.method === "POST") {
    const client = await getClient(env, decodeURIComponent(carouselStepMatch[1]));
    if (!client) return json({ error: "client_not_found" }, 404);
    const status = await stepCarouselTest(env, client, decodeURIComponent(carouselStepMatch[2]));
    return status ? json({ ok: true, test: status }) : json({ error: "not_found" }, 404);
  }
  const carouselTestMatch = url.pathname.match(/^\/api\/master\/carousel-test\/([^/]+)\/(.+)$/);
  if (carouselTestMatch && request.method === "GET") {
    const status = await carouselTestStatus(env, decodeURIComponent(carouselTestMatch[1]), decodeURIComponent(carouselTestMatch[2]));
    return status ? json({ ok: true, test: status }) : json({ error: "not_found" }, 404);
  }

  if (url.pathname === "/api/master/posts" && request.method === "GET") {
    return json({ ok: true, posts: await allPosts(env) });
  }

  // Aprovar ou recusar um post criado pelos agentes (botões do painel Master).
  // Trocar só a legenda de um post que ainda não saiu (02/12/2026). Não mexe na aprovação nem na imagem.
  if (url.pathname === "/api/master/posts/caption" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const clientId = String(body?.clientId || "").trim();
    const postId = String(body?.postId || "").trim();
    const caption = String(body?.caption || "").trim().slice(0, 2200);
    if (!clientId || !postId || !caption) return json({ error: "client_post_and_caption_required" }, 400);
    const result = await env.DB.prepare(
      "UPDATE post_ledger SET caption=?1, updated_at=CURRENT_TIMESTAMP WHERE id=?2 AND client_id=?3 AND COALESCE(media_id,'')='' AND COALESCE(status,'') NOT IN ('published','publishing')"
    ).bind(caption, postId, clientId).run();
    const changed = Number(result?.meta?.changes || 0);
    return changed ? json({ ok: true, postId }) : json({ error: "post_not_editable" }, 409);
  }

  // Refazer as legendas das artes com texto pelo produto escrito nelas (02/12/2026, Adimax). dryRun=true só mostra.
  if (url.pathname === "/api/master/posts/recaption" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const client = await getClient(env, String(body?.clientId || "").trim());
    if (!client) return json({ error: "client_not_found" }, 404);
    const from = new Date(String(body?.from || "")), to = new Date(String(body?.to || ""));
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) return json({ error: "period_invalid" }, 400);
    try {
      return json(await recaptionTextArts(env, client, { from: from.toISOString(), to: to.toISOString(), dryRun: body?.dryRun === true }));
    } catch (error) {
      return json({ error: String(error?.message || error).slice(0, 60) }, 400);
    }
  }

  if (url.pathname === "/api/master/posts/decision" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const clientId = String(body?.clientId || "").trim();
    const postId = String(body?.postId || "").trim();
    const decision = String(body?.decision || "").trim().toLowerCase();
    if (!clientId || !postId) return json({ error: "client_and_post_required" }, 400);
    const client = await getClient(env, clientId);
    if (!client) return json({ error: "client_not_found" }, 404);
    try {
      return json(await decidePost(env, client, postId, decision));
    } catch (error) {
      const code = error instanceof Error ? error.message : String(error);
      return json({ error: code }, code === "not_found" ? 404 : 400);
    }
  }

  // Aprovar várias artes de uma vez (grade do Master). Um cliente por chamada.
  if (url.pathname === "/api/master/posts/approve-many" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const client = await getClient(env, String(body?.clientId || "").trim());
    if (!client) return json({ error: "client_not_found" }, 404);
    try {
      return json(await approvePosts(env, client, body.ids));
    } catch (error) {
      return json({ error: String(error?.message || error).slice(0, 60) }, 400);
    }
  }

  // Excluir post pelo Master (23/10): não publicado → cancela e some; publicado → some do painel.
  if (url.pathname === "/api/master/posts/delete" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const clientId = String(body?.clientId || "").trim();
    const postId = String(body?.postId || "").trim();
    if (!clientId || !postId) return json({ error: "client_and_post_required" }, 400);
    const client = await getClient(env, clientId);
    if (!client) return json({ error: "client_not_found" }, 404);
    try {
      return json(await deletePostFromPanel(env, client, postId));
    } catch (error) {
      const code = error instanceof Error ? error.message : String(error);
      return json({ error: code, message: code === "publishing_in_progress" ? "Este post está sendo publicado agora." : "Não foi possível excluir." }, code === "post_not_found" ? 404 : 409);
    }
  }

  if (url.pathname === "/api/master/leads" && request.method === "GET") {
    return json(await masterLeadSummary(env));
  }

  if (url.pathname === "/api/master/agent-core" && request.method === "GET") {
    return json(await agentCoreDashboard(env));
  }

  const agentCoreMatch = url.pathname.match(/^\/api\/master\/agent-core\/([^/]+)$/);
  if (agentCoreMatch && request.method === "GET") {
    const clientId = decodeURIComponent(agentCoreMatch[1]);
    const client = await getClient(env, clientId);
    if (!client) return json({ error: "not_found" }, 404);
    return json({ ok: true, ...(await agentCoreClientView(env, client)) });
  }

  if (agentCoreMatch && request.method === "PATCH") {
    const clientId = decodeURIComponent(agentCoreMatch[1]);
    const body = await request.json().catch(() => ({}));
    try {
      const config = await saveAgentCoreConfig(env, clientId, body);
      return json({ ok: true, config });
    } catch (error) {
      const code = error instanceof Error ? error.message : String(error);
      return json({ error: code }, code === "client_not_found" ? 404 : 400);
    }
  }

  const agentRunMatch = url.pathname.match(/^\/api\/master\/agent-core\/([^/]+)\/run$/);
  if (agentRunMatch && request.method === "POST") {
    const clientId = decodeURIComponent(agentRunMatch[1]);
    const body = await request.json().catch(() => ({}));
    try {
      return json(await queueManualAgentRun(env, clientId, body.agent || "all"));
    } catch (error) {
      const code = error instanceof Error ? error.message : String(error);
      return json({ error: code }, code === "client_not_found" ? 404 : 400);
    }
  }

  if (url.pathname === "/api/master/instagram" && request.method === "GET") {
    return json(await getMasterInstagramSummary(env, request));
  }

  if (url.pathname === "/api/master/instagram/accounts-status" && request.method === "GET") {
    // Inclui todos os clientes cadastrados (ex.: Flow Arts), não só as contas antigas.
    const clientIds = Array.from(new Set([
      "globalplay-streaming",
      "ragnar-one",
      ...(await listClients(env).catch(() => [])).map(client => String(client?.id || "")).filter(Boolean)
    ])).slice(0, 50);
    const statuses = await Promise.all(clientIds.map(id => instagramCredentialStatus(env, id).catch(() => null)));
    const safe = value => ({
      connected: Boolean(value?.connected),
      source: String(value?.source || "none"),
      expired: Boolean(value?.expired),
      expiresAt: value?.expiresAt || null,
      tokenValid: Boolean(value?.tokenValid),
      accountMatches: Boolean(value?.accountMatches),
      validation: String(value?.validation || "not_connected")
    });
    return json({
      ok: true,
      accounts: Object.fromEntries(clientIds.map((id, index) => [id, safe(statuses[index])]))
    });
  }

  if (url.pathname === "/api/master/instagram" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    try {
      return json(await saveMasterInstagramConfig(env, request, body));
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : String(error) }, 400);
    }
  }

  if (url.pathname === "/api/master/instagram/authorize" && request.method === "GET") {
    const clientId = String(url.searchParams.get("clientId") || "").trim();
    if (!clientId) return redirect("/master?view=settings&oauth=missing_client");
    try {
      const result = await startInstagramOAuth(env, request, clientId, "/master?view=settings&instagram=" + encodeURIComponent(clientId));
      return redirect(result.url);
    } catch (error) {
      return redirect("/master?view=settings&oauth=start_failed");
    }
  }

  if (url.pathname === "/api/master/instagram/oauth-start" && request.method === "GET") {
    const clientId = String(url.searchParams.get("clientId") || "").trim();
    if (!clientId) return json({ error: "client_id_required" }, 400);
    try {
      return json({ ok: true, ...(await startInstagramOAuth(env, request, clientId)) });
    } catch (error) {
      const code = error instanceof Error ? error.message : String(error);
      return json({ error: code || "instagram_oauth_start_failed" }, code === "client_not_found" ? 404 : 400);
    }
  }

  if (url.pathname === "/api/master/instagram/connect-token" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const clientId = String(body?.clientId || "").trim();
    const accessToken = String(body?.accessToken || "").trim();
    if (!clientId || !accessToken) return json({ error: "client_id_and_token_required" }, 400);

    try {
      return json(await connectInstagramWithToken(env, clientId, accessToken));
    } catch (error) {
      const code = error instanceof Error ? error.message : String(error);
      return json({
        error: code || "instagram_reconnect_failed",
        expected: code === "instagram_account_mismatch" ? String(error?.expected || "") : undefined,
        received: code === "instagram_account_mismatch" ? String(error?.received || "") : undefined
      }, code === "client_not_found" ? 404 : 400);
    }
  }

  if (url.pathname === "/api/master/openai" && request.method === "GET") {
    const usage = await tokenUsage(env);
    return json({
      ok: true,
      routing: {
        ragnar: "OPENAI_API_KEY_RAGNAR",
        default: "OPENAI_API_KEY_SHARED"
      },
      usage
    });
  }

  return json({
    error: "not_migrated_yet",
    runtime: "cloudflare-workers",
    path: url.pathname
  }, 501);
}
