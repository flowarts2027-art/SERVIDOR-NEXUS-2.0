import { SHOWCASE_CLIENT } from "./showcase-store.js";
import { frameGuard } from "./frame-guard.js";
import { startMaestroCampaign, loadMaestroCampaign, claimPersistedMaestroBatch, completePersistedMaestroImage, recoverPersistedMaestroCampaign } from "./maestro-store.js";
import { maestroProgress } from "./maestro-continuity.js";
import { handleLibrary, runLibraryAutoSchedule } from "./art-library.js";
import { getClient as getClientById } from "./clients.js";
import { usesGeneratedImage, GENERATION_BLOCKED } from "./no-generation.js";
import { runRepeatArts } from "./repeat-arts.js";
import { runGeminiDaily, geminiDailyClients, campaignStatus, testOneImage, queueCampaign, runQueuedCampaigns, cloudflareImage } from "./gemini-campaign.js";
import { DurableObject } from "cloudflare:workers";
import { handleMcpRequest } from "./mcp-server.js";
import { openAIKeyStatus } from "./openai-routing.js";
import { openAIResponses, tokenUsageToday } from "./openai.js";
import { getState, putState, deleteState } from "./storage.js";
import { handlePortalApi } from "./portal.js";
import { handleGitHubVideoRenderCallback } from "./github-video-render.js";
import { handleMaster, masterLoginPage } from "./master.js";
import { handleErrorCenter } from "./error-center.js";
import { runSchedulerTick, recordSchedulerFailure } from "./scheduler.js";
import { runCronIteration } from "./cron-runtime.js";
import { runClientApprovalNotices } from "./client-approval-notify.js";
import { warmYoutubePosterLibrary } from "./youtube-poster-demand.js";
import { refreshSchedulerIfStale } from "./watchdog.js";
import { processDueJobs, isPublisherOnlyMinute } from "./executor.js";
import { runPublisherRound } from "./publisher-round.js";
import { finishComposedArt, isWatcherMinute, runPostWatcher } from "./post-watcher.js";
import { handleBrand } from "./client-identity.js";
import { handleClientName } from "./client-name.js";
import { clientsWithoutPosts, missingPostsBoard, sendMissingPostsAlert } from "./missing-posts.js";
import { createAgentArt } from "./agent-art.js";
import { handleWhatsAppWebhook, handleWhatsAppProtected, whatsappConfigStatus, retryWhatsAppReplies } from "./whatsapp-agent.js";
import { instagramCredentialStatus, instagramPublishingHealth } from "./instagram-credentials.js";
import { instagramMasterConfigStatus, handleInstagramOAuthCallback, handleInstagramComplianceRequest } from "./instagram.js";
import { masterCredentialsValid, createMasterSession, authenticatePortalUser, createPortalSession, masterSessionCookie, portalSessionCookie, loginRateLimitStatus, recordLoginFailure, clearLoginFailures, resolvePortalSession, resolveMasterSession } from "./auth.js";
import { autonomyOverallHealthy } from "./health-policy.js";
import { buildAutonomyHealthSummary } from "./autonomy-health-summary.js";
import { emergencyPublisherStatus, isD1Emergency, runEmergencyPublisher } from "./emergency-publisher.js";
import { emergencyPublisherDiagnostic } from "./emergency-publisher-diagnostic.js";
import { handleSocialFormatRenderCallback, handleCarouselRenderCallback } from "./format-builder.js";
import { handleReelsEditorMaster, handleReelsEditorCallback } from "./reels-editor.js";
import { runCommentAutoReplies, handleInstagramWebhook } from "./comment-autoreply.js";
import { handleGiftRequest } from "./gift.js";
import { runGiftInbox } from "./gift-dm.js";
import { fixGiftCtaInOpenPosts } from "./gift-cta-fix.js";
import { fixArtTextInOpenPosts } from "./art-text-fix.js";
import { approveSilentPosts, SILENT_APPROVAL_ENABLED } from "./auto-approve.js";
import { ensureDemoClient } from "./demo-client.js";
import { handleSiteHit, siteStats } from "./site-analytics.js";
import { handleProspectsRoute } from "./prospects.js";
import { handleCrmRoute } from "./crm.js";
import { handleCommercialRadar } from "./commercial-radar.js";
import { runCompetitorWatch } from "./radar-competitor-watch.js";
import { runRadarDiscovery } from "./radar-discovery-feed.js";
import { canonicalSiteRedirect } from "./site-host.js";
import { handleCrmSendRoute } from "./crm-send.js";
import { handleDailyRoute, runDailyProspects } from "./daily-prospects.js";
import { handleViralRadarRoute, handleFacebookCallback, runViralRadar } from "./viral-radar.js";
import { handleFacebookPageRoute, runFacebookCrosspostQueue } from "./facebook-page.js";
import { handlePushRoute } from "./push.js";
import { handleCaptadorMaster } from "./captador.js";
import { handleAdsMaster } from "./ads.js";
import { runAllClientDaily } from "./captador-daily.js";
import { handleClientCampaignMaster } from "./client-campaign.js";
import { handleManualReelMaster } from "./manual-reel.js";
import { handleManualCarouselMaster } from "./manual-carousel.js";
import { handleMasterUpload } from "./master-upload.js";
import { handlePublicSignup } from "./signup.js";
import { handleAnimatedReelMaster, handleAnimatedReelCallback } from "./animated-reel.js";
import { runAutoReels, handleAutoReelMaster } from "./auto-reel.js";
import { handleShowcasePage, handleShowcaseMaster, handleShowcaseExtras } from "./showcase.js";
import { listClients } from "./clients.js";
import { clientScreenName } from "./client-display.js";

// Keep the exact legacy export name until Cloudflare removes its existing Durable Objects.
export class YoutubeDownloader extends DurableObject {
  async fetch() {
    return new Response(JSON.stringify({
      ok: false,
      error: "youtube_container_not_enabled"
    }), {
      status: 503,
      headers: { "content-type": "application/json; charset=utf-8" }
    });
  }
}

// Another existing Durable Object namespace uses this capitalization.
export class YouTubeDownloader extends YoutubeDownloader {}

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

function authorized(request, env) {
  const expected = String(env.NEXUS_SECRET_KEY || "");
  const provided = String(request.headers.get("authorization") || "");
  return Boolean(expected && provided === `Bearer ${expected}`);
}

// Auditoria 27/11/2026: chave interna (Bearer) ou login do Master.
async function internalOrMaster(request, env) {
  if (authorized(request, env)) return true;
  return Boolean(await resolveMasterSession(env, request).catch(() => null));
}

function requireAuth(request, env) {
  return authorized(request, env) ? null : json({ error: "unauthorized" }, 401);
}

// Cabeçalhos básicos de segurança (auditoria SEO de 11/11/2026) e charset nas páginas HTML.
function secureHeaders(source) {
  const headers = new Headers(source);
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "strict-origin-when-cross-origin");
  headers.set("strict-transport-security", "max-age=31536000");
  if (/^text\/html\s*$/i.test(headers.get("content-type") || "")) headers.set("content-type", "text/html; charset=utf-8");
  return headers;
}

async function asset(env, request, pathname) {
  if (!env.ASSETS) return json({ error: "assets_binding_unavailable" }, 503);
  const target = new URL(request.url);
  // ASSETS canonicalizes portal.html to /portal. Fetch the canonical URL
  // directly so the outer /portal response cannot redirect to itself.
  // O mesmo vale para /site.html (o site abre em flowarts.com.br sem pular para /site).
  target.pathname = /^\/(portal|site)\.html$/.test(pathname) ? pathname.slice(0, -5) : pathname;
  target.search = "";
  const response = await env.ASSETS.fetch(new Request(target.toString(), request));
  // Mesmo conteúdo de secureHeaders(), escrito aqui porque o teste de rotas avalia asset() sozinha.
  const headers = new Headers(response.headers);
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "strict-origin-when-cross-origin");
  headers.set("strict-transport-security", "max-age=31536000");
  if (/^text\/html\s*$/i.test(headers.get("content-type") || "")) headers.set("content-type", "text/html; charset=utf-8");
  if (["/portal.html", "/client-lite.js", "/client-lite.css"].includes(pathname)) {
    headers.set("cache-control", "no-store, no-cache, must-revalidate");
    headers.set("pragma", "no-cache");
    headers.set("expires", "0");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

async function mediaResponse(request, env, url) {
  if (!env.MEDIA) return json({ error: "r2_unavailable" }, 503);

  let key = "";
  try {
    key = decodeURIComponent(url.pathname.slice("/media/".length));
  } catch {
    return json({ error: "invalid_media_path" }, 400);
  }

  if (!key || key.includes("..") || key.includes("\\") || key.startsWith("/")) {
    return json({ error: "not_found" }, 404);
  }

  const publicMedia = key.startsWith("branding/") || key.startsWith("posts/");
  const protectedMatch = key.match(/^(?:videos|library|material)\/([^/]+)\//);
  if (!publicMedia && !protectedMatch) return json({ error: "not_found" }, 404);

  if (protectedMatch) {
    const clientId = String(protectedMatch[1] || "");
    const portal = await resolvePortalSession(env, request).catch(() => null);
    // Quem está logado no Master e também num painel de cliente (outro cliente) continua vendo as imagens.
    const master = portal?.clientId === clientId ? null : await resolveMasterSession(env, request).catch(() => null);
    if ((!portal || portal.clientId !== clientId) && !master) {
      return json({ error: "unauthorized" }, 401);
    }
  }

  const isHead = request.method === "HEAD";
  let object;
  try {
    object = isHead
      ? await env.MEDIA.head(key)
      : await env.MEDIA.get(key, request.headers.get("range") ? { range: request.headers } : undefined);
  } catch {
    return new Response(null, { status: 416, headers: { "accept-ranges": "bytes" } });
  }
  if (!object) return json({ error: "not_found" }, 404);

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  if (object.httpEtag) headers.set("etag", object.httpEtag);
  headers.set("accept-ranges", "bytes");
  headers.set("x-content-type-options", "nosniff");
  headers.set("cache-control", publicMedia ? "public, max-age=31536000, immutable" : "private, no-store");

  let status = 200;
  if (!isHead && object.range && Number.isFinite(object.range.offset) && Number.isFinite(object.range.length)) {
    const rangeStart = Number(object.range.offset);
    const rangeLength = Number(object.range.length);
    headers.set("content-range", "bytes " + rangeStart + "-" + (rangeStart + rangeLength - 1) + "/" + object.size);
    headers.set("content-length", String(rangeLength));
    status = 206;
  } else if (Number.isFinite(object.size)) {
    headers.set("content-length", String(object.size));
  }

  return new Response(isHead ? null : object.body, { status, headers });
}

async function health(env) {
  let d1 = false;
  try {
    const row = await env.DB.prepare("SELECT 1 AS ok").first();
    d1 = Number(row?.ok || 0) === 1;
  } catch {
    d1 = false;
  }
  return json({
    ok: d1,
    service: "Servidor Nexus",
    runtime: "cloudflare-workers",
    migrationMode: false,
    database: d1 ? "d1-ready" : "d1-unavailable",
    media: env.MEDIA ? "r2-bound" : "r2-unavailable",
    assets: env.ASSETS ? "bound" : "unavailable",
    openai: {
      shared: openAIKeyStatus(env, "shared-client").configured,
      ragnar: openAIKeyStatus(env, env.RAGNAR_CLIENT_ID || "ragnar-one").configured
    },
    whatsapp: whatsappConfigStatus(env)
  }, d1 ? 200 : 503);
}

async function autonomyHealth(env, detailed = false) {
  if (!detailed) {
    try {
      return json(await buildAutonomyHealthSummary(env), 200);
    } catch (error) {
      return json({
        ok: false,
        runtime: "cloudflare-workers",
        errorCode: /free tier daily row read limit/i.test(String(error?.message || error))
          ? "d1_daily_read_limit"
          : "health_summary_error"
      }, 503);
    }
  }

  const expectedAgents = [
    "RADAR","ESTRATEGISTA","PESQUISADOR","ANALISTA","CREATOR","COPY CHIEF",
    "DESIGNER","FORMAT BUILDER","VIDEO","PUBLISHER","ODIN","SUPORTE","AUDITOR","GROWTH"
  ];
  try {
    const [heartbeatRow, clientsResult, executionsResult, leadRunsResult, leadConfigsResult, leadCountsResult, postsResult, jobsResult, openaiResult, tokenUsageResult, agentStateResult] = await Promise.all([
      env.DB.prepare(
        "SELECT value_json,updated_at FROM nexus_state WHERE namespace='scheduler' AND item_key='heartbeat' AND client_id='' LIMIT 1"
      ).first(),
      env.DB.prepare(
        "SELECT id,name,status FROM clients WHERE status='online' ORDER BY id"
      ).all(),
      env.DB.prepare(
        "SELECT client_id,agent,status,detail_json,created_at FROM agent_executions ORDER BY created_at DESC LIMIT 500"
      ).all(),
      env.DB.prepare(
        "SELECT client_id,status,finished_at,analyzed,new_leads,payload_json FROM lead_hunter_runs ORDER BY COALESCE(finished_at,created_at) DESC LIMIT 100"
      ).all(),
      env.DB.prepare(
        "SELECT client_id,value_json FROM nexus_state WHERE namespace='lead-hunter' AND item_key='config'"
      ).all(),
      env.DB.prepare(
        "SELECT client_id,COUNT(*) AS total FROM leads GROUP BY client_id"
      ).all(),
      env.DB.prepare(
        "SELECT id,client_id,scheduled_for,status,approval_status,media_id,error,payload_json,created_at,updated_at FROM post_ledger WHERE client_id IN ('globalplay-streaming','ragnar-one') ORDER BY created_at DESC LIMIT 60"
      ).all(),
      env.DB.prepare(
        "SELECT client_id,kind,status,attempts,due_at,updated_at,last_error FROM scheduled_jobs WHERE client_id IN ('globalplay-streaming','ragnar-one') ORDER BY created_at DESC LIMIT 60"
      ).all(),
      env.DB.prepare(
        "SELECT client_id,status,detail,updated_at FROM openai_runtime_status WHERE client_id IN ('globalplay-streaming','ragnar-one')"
      ).all().catch(() => ({ results: [] })),
      env.DB.prepare(
        "SELECT client_id,day_key,used_tokens,calls,last_model,updated_at FROM token_usage WHERE client_id IN ('globalplay-streaming','ragnar-one') AND day_key=date('now','-3 hours')"
      ).all().catch(() => ({ results: [] })),
      env.DB.prepare(
        "SELECT client_id,value_json,updated_at FROM nexus_state WHERE namespace='agent-core' AND item_key='state' AND client_id IN ('globalplay-streaming','ragnar-one')"
      ).all().catch(() => ({ results: [] }))
    ]);

    const heartbeat = (() => {
      try { return JSON.parse(String(heartbeatRow?.value_json || "{}")); } catch { return {}; }
    })();
    const now = Date.now();
    const heartbeatMs = Date.parse(String(heartbeatRow?.updated_at || heartbeat?.at || ""));
    const heartbeatAgeSeconds = Number.isFinite(heartbeatMs) ? Math.max(0, Math.round((now - heartbeatMs) / 1000)) : null;

    const latest = new Map();
    for (const row of executionsResult?.results || []) {
      const key = String(row.client_id || "") + "::" + String(row.agent || "").toUpperCase();
      if (!latest.has(key)) latest.set(key, row);
    }
    const lastLeadRun = new Map();
    for (const row of leadRunsResult?.results || []) {
      if (!lastLeadRun.has(row.client_id)) lastLeadRun.set(row.client_id, row);
    }
    const leadConfigs = new Map((leadConfigsResult?.results || []).map(row => {
      try { return [row.client_id, JSON.parse(row.value_json || "{}")] ; }
      catch { return [row.client_id, {}]; }
    }));
    const leadCounts = new Map((leadCountsResult?.results || []).map(row => [row.client_id, Number(row.total || 0)]));
    const tokenUsage = new Map((tokenUsageResult?.results || []).map(row => [row.client_id, row]));
    const agentStates = new Map((agentStateResult?.results || []).map(row => {
      try { return [row.client_id, { value: JSON.parse(row.value_json || "{}"), updatedAt: row.updated_at }]; }
      catch { return [row.client_id, { value: {}, updatedAt: row.updated_at }]; }
    }));

    const instagramHealth = new Map(await Promise.all(
      (clientsResult?.results || []).map(async client => [
        String(client.id),
        await instagramCredentialStatus(env, client.id).catch(() => ({
          connected: false,
          source: "unknown",
          expired: false,
          expiresAt: null,
          fallbackReason: "",
          tokenValid: false,
          accountMatches: false,
          validation: "diagnostic_error"
        }))
      ])
    ));

    const clients = (clientsResult?.results || []).map(client => {
      const agents = expectedAgents.map(agent => {
        const row = latest.get(String(client.id) + "::" + agent);
        let detail = {};
        if (agent === "PUBLISHER") {
          try { detail = JSON.parse(row?.detail_json || "{}"); } catch {}
        }
        const at = row?.created_at || null;
        const ageMinutes = at && Number.isFinite(Date.parse(at))
          ? Math.max(0, Math.round((now - Date.parse(at)) / 60000))
          : null;
        const result = {
          agent,
          status: row?.status || "never",
          lastRunAt: at,
          ageMinutes
        };
        if (agent === "PUBLISHER") {
          const m = detail?.metadata || {};
          result.result = {
            candidates: Number(detail.quantity || 0),
            published: Number(m.published || 0),
            failed: Number(m.failed || 0),
            awaitingApproval: Number(m.awaitingApproval || 0),
            awaitingMedia: Number(m.awaitingMedia || 0),
            duplicateMediaBlocked: Number(m.duplicateMediaBlocked || 0),
            duplicateCaptionBlocked: Number(m.duplicateCaptionBlocked || 0)
          };
        }
        return result;
      });
      const missing = agents.filter(item => item.status === "never").map(item => item.agent);
      const leadSettings = leadConfigs.get(client.id) || {};
      const defaultAuto = ["globalplay-streaming", "ragnar-one"].includes(client.id);
      const autoEnabled = leadSettings.enabled !== false && (leadSettings.autoRun === undefined ? defaultAuto : leadSettings.autoRun === true);
      const leadRun = lastLeadRun.get(client.id);
      let leadPayload={};
      try { leadPayload=JSON.parse(String(leadRun?.payload_json||"{}")); } catch {}
      const leadErrors=Array.isArray(leadPayload.errors)?leadPayload.errors.map(String):[];
      const leadSources=leadPayload.sources&&typeof leadPayload.sources==="object"?leadPayload.sources:{};
      const leadDiagnostic=leadErrors.some(x=>/permission|oauth|token|authoriz|scope|forbidden|access/i.test(x))
        ?"permission_or_auth_error"
        :Number(leadRun?.analyzed||0)===0&&Number(leadSources.metaComments||0)===0&&leadErrors.length===0
          ?"no_comments_found"
          :leadErrors.length?"collection_error":"ok";
      const usage=tokenUsage.get(client.id)||{};
      const dailyLimit=Math.max(1,Number(env.NEXUS_OPENAI_DAILY_TOKEN_LIMIT||30000));
      const usedTokens=Math.max(0,Number(usage.used_tokens||0));
      const provider=(openaiResult?.results||[]).find(row=>row.client_id===client.id);
      const openaiBlocked=usedTokens>=dailyLimit||String(provider?.status||"")==="quota_exhausted";
      const stateEntry=agentStates.get(client.id)||{value:{},updatedAt:null};
      const nextCycleMs=Date.parse(String(stateEntry.value?.nextCycleAt||""));
      const cycleDelayed=Number.isFinite(nextCycleMs)&&now-nextCycleMs>5*60*1000;
      const posts = (postsResult?.results || []).filter(row => row.client_id === client.id).slice(0, 12).map(row => {
        let payload = {};
        try { payload = JSON.parse(row.payload_json || "{}"); } catch {}
        const code = String(row.error || "");
        return {
          id: row.id, scheduledFor: row.scheduled_for, status: row.status,
          approval: row.approval_status, mediaIdPresent: Boolean(row.media_id),
          imagePresent: Boolean(payload.imageUrl || payload.publicImageUrl),
          copyChief: payload.qualityGates?.copyChief || null,
          designer: payload.qualityGates?.designer || null,
          reviewStatus: payload.visualReview?.status || null,
          reviewAttempts: Math.max(0, Number(payload.visualReview?.attempts || 0)),
          diagnosticRetry: payload.visualReview?.diagnosticRetry === true,
          reviewReason: /^[a-z_0-9]+$/.test(String(payload.visualReview?.reason || ""))
            ? String(payload.visualReview.reason).slice(0, 80) : null,
          blockedMediaPresent: Boolean(payload.blockedDesignerMedia),
          blockedMediaIsCorruptLegacy: /\/assets\/ragnar\/nordic-cinema-0[123]\.png(?:[?#]|$)/i.test(String(payload.blockedDesignerMedia||"")),
          blockedReviewStatus: ["approved","rejected","unavailable"].includes(String(payload.blockedDesignerReviewStatus||""))
            ? payload.blockedDesignerReviewStatus : null,
          blockedReviewChecks: payload.blockedDesignerReviewChecks && typeof payload.blockedDesignerReviewChecks === "object"
            ? Object.fromEntries(["singleScene","noCollage","legibleText","brandCorrect","originalGenericVisual","screenContentCoherent"]
              .filter(key => typeof payload.blockedDesignerReviewChecks[key] === "boolean")
              .map(key => [key,payload.blockedDesignerReviewChecks[key]])) : null,
          recoveryAttempted: Boolean(payload.blockedDesignerRecoveryAttemptedAt),
          retries: Number(payload.retryCount || 0),
          publishedAt: payload.publishedAt || null,
          errorCode: /^[a-z_]+$/.test(code) ? code.slice(0, 80) : (code ? "external_api_error" : ""),
          createdAt: row.created_at, updatedAt: row.updated_at
        };
      });
      const jobs = (jobsResult?.results || []).filter(row => row.client_id === client.id).slice(0, 12).map(row => ({
        kind: row.kind, status: row.status, attempts: row.attempts,
        dueAt: row.due_at, updatedAt: row.updated_at,
        errorCode: /^[a-z_]+$/.test(String(row.last_error || "")) ? String(row.last_error).slice(0, 80) : (row.last_error ? "execution_error" : "")
      }));
      return {
        ...(detailed?{clientId:client.id,clientName:clientScreenName(client)}:{}),
        status: client.status,
        agents,
        allAgentsSeen: missing.length === 0,
        missingAgents: missing,
        instagramConnection: (() => {
          const raw=instagramHealth.get(String(client.id)) || {};
          const safe={
            connected:Boolean(raw.connected),
            tokenValid:Boolean(raw.tokenValid),
            accountMatches:Boolean(raw.accountMatches),
            validation:String(raw.validation||"unknown")
          };
          return detailed?{...safe,source:raw.source||"unknown",expired:Boolean(raw.expired),expiresAt:raw.expiresAt||null,fallbackReason:raw.fallbackReason||""}:safe;
        })(),
        cycleHealth:{
          status:String(stateEntry.value?.lastCycleStatus||"unknown"),
          delayed:cycleDelayed,
          stage:String(stateEntry.value?.lastCycleStage||"unknown"),
          errorCode:(()=>{
            const raw=String(stateEntry.value?.lastCycleError||"").trim();
            if(!raw)return "";
            return /^[a-z_0-9:-]+$/i.test(raw)?raw.slice(0,120):"cycle_execution_error";
          })(),
          ...(detailed?{lastCycleAt:stateEntry.value?.lastCycleAt||null,nextCycleAt:stateEntry.value?.nextCycleAt||null}:{})
        },
        publishingDiagnostic: {
          ...(detailed?{posts,jobs}:{}),
          openai: {
            status: openaiBlocked?"blocked":(provider?.status || "unknown"),
            budgetBlocked:openaiBlocked,
            percent:Math.min(100,Math.round((usedTokens/dailyLimit)*100)),
            ...(detailed?{usedTokens,limitTokens:dailyLimit,
              code:/^[a-z_0-9]+$/.test(String(provider?.detail||""))?String(provider.detail).slice(0,80):(provider?.detail?"provider_error":""),
              updatedAt:provider?.updated_at||null
            }:{})
          },
          zeroPublishReason:(()=>{
            const publisher=agents.find(item=>item.agent==="PUBLISHER");
            const r=publisher?.result||{};
            if(Number(r.published||0)>0)return "";
            if(openaiBlocked)return "openai_budget_blocked";
            if(Number(r.awaitingMedia||0)>0)return "awaiting_unique_media";
            if(Number(r.awaitingApproval||0)>0)return "quality_gate_pending";
            if(cycleDelayed)return "cycle_delayed";
            return "no_due_approved_post";
          })()
        },
        leadCapture: {
          autoEnabled,
          diagnostic:leadDiagnostic,
          ...(detailed?{
            lastRunAt:leadRun?.finished_at||null,
            lastRunStatus:leadRun?.status||"never",
            lastAnalyzed:Number(leadRun?.analyzed||0),
            lastNew:Number(leadRun?.new_leads||0),
            totalLeads:leadCounts.get(client.id)||0,
            sources:leadSources,errorCount:leadErrors.length
          }:{})
        }
      };
    });

    const schedulerHealthy = heartbeatAgeSeconds !== null
      && heartbeatAgeSeconds <= 180
      && heartbeat?.failed !== true;
    const instagramCentral = await instagramMasterConfigStatus(env).catch(() => ({
      configured: false,
      appIdConfigured: false,
      appSecretConfigured: false,
      appIdSource: "unknown",
      appSecretSource: "unknown",
      updatedAt: null
    }));

    return json({
      ok: autonomyOverallHealthy({ schedulerHealthy, clients }),
      runtime: "cloudflare-workers",
      automationActive: String(env.CLOUDFLARE_AUTOMATION_ACTIVE || "").toLowerCase() === "true",
      expectedAgents: expectedAgents.length,
      instagramCentral: detailed ? instagramCentral : { configured:Boolean(instagramCentral?.configured) },
      scheduler: {
        healthy: schedulerHealthy,
        lastHeartbeatAt: heartbeatRow?.updated_at || heartbeat?.at || null,
        ageSeconds: heartbeatAgeSeconds,
        errorCode: String(heartbeat?.errorCode || ""),
        summary: heartbeat
      },
      clients
    }, 200);
  } catch (error) {
    return json({
      ok: false,
      runtime: "cloudflare-workers",
      error: String(error instanceof Error ? error.message : error).slice(0, 500)
    }, 503);
  }
}

async function handleState(request, env, url) {
  const denied = requireAuth(request, env);
  if (denied) return denied;

  const namespace = url.searchParams.get("namespace") || "";
  const itemKey = url.searchParams.get("key") || "";
  const clientId = url.searchParams.get("clientId") || "";
  if (!namespace || !itemKey) return json({ error: "namespace_and_key_required" }, 400);

  if (request.method === "GET") {
    const record = await getState(env, namespace, itemKey, clientId);
    return record ? json({ ok: true, record }) : json({ error: "not_found" }, 404);
  }

  if (request.method === "PUT") {
    const body = await request.json().catch(() => ({}));
    const record = await putState(env, namespace, itemKey, clientId, body?.value ?? body);
    return json({ ok: true, record });
  }

  if (request.method === "DELETE") {
    const deleted = await deleteState(env, namespace, itemKey, clientId);
    return json({ ok: true, deleted });
  }

  return json({ error: "method_not_allowed" }, 405);
}

async function handleOpenAIResponses(request, env) {
  const denied = requireAuth(request, env);
  if (denied) return denied;
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const body = await request.json().catch(() => ({}));
  const clientId = String(body?.clientId || "").trim();
  if (!clientId) return json({ error: "client_id_required" }, 400);

  const exists = await env.DB.prepare("SELECT id FROM clients WHERE id = ?1 LIMIT 1").bind(clientId).first();
  if (!exists) return json({ error: "client_not_found" }, 404);

  try {
    const result = await openAIResponses(env, clientId, body);
    return json(result);
  } catch (error) {
    return json({
      error: error instanceof Error ? error.message : String(error),
      detail: error?.detail || null
    }, Number(error?.status || 502));
  }
}

const MINUTE_CRON = "* * * * *";

export default {
  async scheduled(event, env, ctx) {
    const at = new Date(event.scheduledTime || Date.now());
    // Cron de 1 minuto: só o direct do brinde ("Já segui") e, a cada 5 min, os comentários QUERO.
    if (String(event.cron || "") === MINUTE_CRON) {
      // 04/11/2026: postagens falhavam com "Too many subrequests" porque a rodada de 15 min faz tudo junto.
      // Nos minutos terminados em 2 e 7 esta rodada só publica, com o limite do Worker livre (trava em publish-budget.js).
      if (isPublisherOnlyMinute(at)) {
        ctx.waitUntil(runPublisherRound(env, at).then(out => console.log("publisher_only_minute", JSON.stringify(out))).catch(error =>
          console.warn("publisher_only_minute_failed", String(error?.message || error).slice(0, 140))
        ));
        return;
      }
      // Vigia "cliente nunca fica sem post": minutos terminados em 4 e 9, sozinho, porque gerar imagem gasta os pedidos da execução.
      if (isWatcherMinute(at)) {
        ctx.waitUntil(runPostWatcher(env, at).then(out => console.log("post_watcher", JSON.stringify(out))).catch(error =>
          console.warn("post_watcher_failed", String(error?.message || error).slice(0, 140))
        ));
        return;
      }
      // Flow Arts only: authorized feed, hourly and disabled unless configured.
      if (at.getUTCMinutes() === 0 && env.RADAR_FEED_URL && env.RADAR_FEED_HOST) {
        ctx.waitUntil(runRadarDiscovery(env).then(out => console.log("flow_radar_discovery", JSON.stringify(out))).catch(error => console.warn("flow_radar_discovery_failed", String(error?.message || error).slice(0, 120))));
      }
      // Vigia de concorrentes do Radar Flow Arts (01/11): uma vez por dia, 09:07 de Brasília.
      if (at.getUTCHours() === 12 && at.getUTCMinutes() === 7) {
        ctx.waitUntil(runCompetitorWatch(env, at).then(out => console.log("flow_radar_competitor_watch", JSON.stringify({ ok: out.ok, error: out.error || "", posts: out.posts?.length || 0, skipped: out.skipped || "" }))).catch(error => console.warn("flow_radar_competitor_watch_failed", String(error?.message || error).slice(0, 120))));
      }
      // David (17/12/2026): termina as respostas do WhatsApp que o webhook não conseguiu mandar a tempo.
      ctx.waitUntil(retryWhatsAppReplies(env).then(out => {
        if (out.checked) console.log("whatsapp_retry", JSON.stringify(out));
      }).catch(error => console.warn("whatsapp_retry_failed", String(error?.message || error).slice(0, 140))));
      // Campanhas pedidas pelo Master (fila): roda aqui porque o cron aguenta até 15 minutos.
      ctx.waitUntil(runQueuedCampaigns(env).catch(error =>
        console.warn("gemini_queue_failed", String(error?.message || error).slice(0, 140))
      ));
      // Fila do Facebook (28/10): um post por minuto vai para a Página, depois de sair no Instagram.
      ctx.waitUntil(runFacebookCrosspostQueue(env).catch(error =>
        console.warn("facebook_crosspost_failed", String(error?.message || error).slice(0, 140))
      ));
      // Aprovação por silêncio (03/11): DESLIGADA em 12/12/2026 a pedido do Rodrigo (nada sai sem o cliente aprovar).
      if (SILENT_APPROVAL_ENABLED) ctx.waitUntil(approveSilentPosts(env, { now: at }).then(out => {
        if (out.approved.length || out.noWindow.length) console.log("silent_approval", JSON.stringify(out));
      }).catch(error =>
        console.warn("silent_approval_failed", String(error?.message || error).slice(0, 140))
      ));
      // Agente "Texto nas artes" (29/10): 1 post por minuto; imagem sem texto ganha logo, título e botão do Nexus.
      ctx.waitUntil(fixArtTextInOpenPosts(env, { now: at, limit: 1 }).catch(error =>
        console.warn("art_text_fix_failed", String(error?.message || error).slice(0, 140))
      ));
      ctx.waitUntil(runGiftInbox(env, at).catch(error =>
        console.warn("gift_inbox_failed", String(error?.message || error).slice(0, 140))
      ));
      if (at.getUTCMinutes() % 5 === 0 && at.getUTCMinutes() % 15 !== 0) {
        ctx.waitUntil(runCommentAutoReplies(env, at).catch(error =>
          console.warn("comment_autoreply_failed", String(error?.message || error).slice(0, 140))
        ));
      }
      return;
    }
    // Aviso de postagem faltando por WhatsApp: desligado até a Meta liberar (NEXUS_MISSING_POSTS_WHATSAPP).
    ctx.waitUntil(sendMissingPostsAlert(env, at).catch(error =>
      console.warn("missing_posts_alert_failed", String(error?.message || error).slice(0, 140))
    ));
    // Poster discovery runs independently; failures must never block Instagram cron.
    ctx.waitUntil(warmYoutubePosterLibrary(env, at).catch(error =>
      console.warn("youtube_poster_library_refresh_failed", String(error?.message || error).slice(0, 140))
    ));
    // Café Brisa (demonstração): cria uma vez e pausa ao chegar no limite de posts.
    ctx.waitUntil(ensureDemoClient(env).catch(error =>
      console.warn("demo_client_failed", String(error?.message || error).slice(0, 140))
    ));
    // Posts prontos sem "Comente QUERO" ganham a chamada do brinde antes de sair.
    ctx.waitUntil(fixGiftCtaInOpenPosts(env).catch(error =>
      console.warn("gift_cta_fix_failed", String(error?.message || error).slice(0, 140))
    ));
    // Reel automático (desligado por padrão; liga no Master). Só cria rascunho: o cliente aprova.
    ctx.waitUntil(runAutoReels(env, at).catch(error =>
      console.warn("auto_reel_failed", String(error?.message || error).slice(0, 140))
    ));
    // Campanha diária com o Gemini (28/10): entre 6h e 8h gera as artes dos clientes ligados e manda ao painel, esperando aprovação.
    ctx.waitUntil(runGeminiDaily(env, at).catch(error =>
      console.warn("gemini_daily_failed", String(error?.message || error).slice(0, 140))
    ));
    // Repetição das artes já publicadas (27/11): a GILTEC da Sheila repete 1 post e 1 story por dia, sem imagem nova.
    ctx.waitUntil(runRepeatArts(env, at).then(out => { if (out.ran && out.results.length) console.log("repeat_arts", JSON.stringify(out)); }).catch(error =>
      console.warn("repeat_arts_failed", String(error?.message || error).slice(0, 140))
    ));
    // Biblioteca de artes (28/10): de hora em hora, imagens livres ganham os horários livres dos próximos 7 dias.
    if (at.getUTCMinutes() < 15) {
      ctx.waitUntil((async () => {
        const rows = await env.DB.prepare("SELECT id, name, niche, instagram, status, config_json FROM clients WHERE status = 'online'").all().catch(() => ({ results: [] }));
        const list = (rows?.results || []).map(r => { let config = {}; try { config = JSON.parse(r.config_json || "{}"); } catch { config = {}; } return { ...r, config }; });
        return runLibraryAutoSchedule(env, list, at);
      })().catch(error => console.warn("art_library_failed", String(error?.message || error).slice(0, 140))));
    }
    // Caçador diário (a partir das 9h): separa empresas para o Rodrigo chamar e avisa o celular. Não envia nada.
    ctx.waitUntil(runDailyProspects(env, at).catch(error =>
      console.warn("daily_prospects_failed", String(error?.message || error).slice(0, 140))
    ));
    // Busca diária do Captador de cada cliente (22/10): separa até 10 empresas por dia. Não envia nada.
    ctx.waitUntil(runAllClientDaily(env, at, listClients).catch(error =>
      console.warn("client_daily_prospects_failed", String(error?.message || error).slice(0, 140))
    ));
    // Radar de virais: 1 vez por semana olha as hashtags dos nichos (só se o Facebook estiver conectado).
    ctx.waitUntil(runViralRadar(env, at).catch(error =>
      console.warn("viral_radar_failed", String(error?.message || error).slice(0, 140))
    ));
    // Aviso no WhatsApp do cliente: arte nova esperando aprovação (02/11). Desligado até CLIENT_APPROVAL_WHATSAPP=on.
    ctx.waitUntil(runClientApprovalNotices(env, at).then(out => { if (!out.skipped) console.log("client_approval_notices", JSON.stringify(out)); }).catch(error =>
      console.warn("client_approval_notices_failed", String(error?.message || error).slice(0, 140))
    ));
    // Auto-responder de comentários (funil QUERO/EXEMPLO → WhatsApp).
    ctx.waitUntil(runCommentAutoReplies(env, at).catch(error =>
      console.warn("comment_autoreply_failed", String(error?.message || error).slice(0, 140))
    ));
    ctx.waitUntil(
      runCronIteration({
        at,
        runScheduler: current => runSchedulerTick(env, current),
        recordFailure: (current, error) => recordSchedulerFailure(env, current, error).catch(() => "scheduler_tick_error"),
        // 04/11/2026: a rodada de 15 min não publica. Quem publica é o minuto próprio (terminados em 2 e 7),
        // porque aqui as outras tarefas já gastam o limite de 50 pedidos e o post falhava.
        processJobs: current => processDueJobs(env, current, { skipKind: "publisher-sweep" })
      }).catch(async error => {
        if (!isD1Emergency(error)) throw error;
        return runEmergencyPublisher(env, at);
      })
    );
  },

  async fetch(request, env, ctx) {
    return frameGuard(await this.routeRequest(request, env, ctx));
  },

  async routeRequest(request, env, ctx) {
    const url = new URL(request.url);
    const siteRedirect = canonicalSiteRedirect(url, request.method);
    if (siteRedirect) return Response.redirect(siteRedirect, 301);

    // Arte montada no GitHub volta aqui, com a senha de uso único do pedido.
    const composed = url.pathname.match(/^\/api\/internal\/art-compose\/([^/]+)$/);
    if (composed && request.method === "POST") {
      const out = await finishComposedArt(env, decodeURIComponent(composed[1]), request.headers.get("x-nexus-callback"), new Uint8Array(await request.arrayBuffer()));
      return json(out, out.status);
    }

    // Conector MCP (Claude/ChatGPT), só leitura no passo 1. Ver src/mcp-server.js.
    if (url.pathname === "/mcp" || url.pathname.startsWith("/mcp/")) {
      const mcpResponse = await handleMcpRequest(request, env, url);
      if (mcpResponse) return mcpResponse;
    }

    if (url.pathname === "/" && request.method === "GET") {
      // flowarts.com.br (e www) abre o site da Flow Arts; o painel fica em painel.flowarts.com.br.
      if (/^(www\.)?flowarts\.com\.br$/i.test(url.hostname)) return asset(env, request, "/site.html");
      return redirect("/login");
    }

    // Maestro: authenticated master-only campaign ledger. Does not generate or publish media.
    if (url.pathname === "/api/master/maestro") {
      const master = await resolveMasterSession(env, request).catch(() => null);
      if (!master) return json({error:"unauthorized"},401);
      try {
        if (request.method === "GET") {
          const clientId = url.searchParams.get("clientId"), campaignId = url.searchParams.get("campaignId");
          const campaign = await loadMaestroCampaign(env,clientId,campaignId);
          return campaign ? json({ok:true,campaign,progress:maestroProgress(campaign)}) : json({error:"not_found"},404);
        }
        if (request.method === "POST") {
          const body = await request.json();
          if (body.action === "create") {
            const campaign = await startMaestroCampaign(env,body);
            return json({ok:true,campaign,progress:maestroProgress(campaign)});
          }
          if (body.action === "claim") {
            // No paid image executor wired yet; never claim tasks unless explicitly configured.
            const batch = await claimPersistedMaestroBatch(env,{...body,executorAvailable:false});
            return json({ok:true,claimed:batch.claimed,progress:batch.progress,reason:batch.reason});
          }
          if (body.action === "recover") {
            const result = await recoverPersistedMaestroCampaign(env,body);
            return json({ok:true,...result});
          }
          // Receipt-only operation: accepts audited external images, never generates or publishes.
          if (body.action === "complete") {
            const result = await completePersistedMaestroImage(env,body);
            return json({ok:true,accepted:result.accepted,progress:result.progress});
          }
          return json({error:"invalid_action"},400);
        }
        return json({error:"method_not_allowed"},405);
      } catch (error) {return json({error:String(error?.message||"maestro_failed")},400);}
    }

    if (url.pathname === "/api/emergency-publisher-diagnostic" && request.method === "GET") {
      return emergencyPublisherDiagnostic(request, env);
    }

    if (url.pathname === "/api/emergency-publisher-status" && request.method === "GET") {
      if (!(await internalOrMaster(request, env))) return json({ error: "unauthorized" }, 401);
      return json(await emergencyPublisherStatus(env, new Date()));
    }

    if (url.pathname === "/api/emergency-publish-now" && request.method === "POST") {
      const expected = String(env.EMERGENCY_TRIGGER_TOKEN || "");
      const provided = String(request.headers.get("x-nexus-emergency-token") || "");
      if (!expected || !provided || provided !== expected) {
        return json({ error: "unauthorized" }, 401);
      }
      const targetClientId = String(url.searchParams.get("clientId") || "").trim();
      const format = String(url.searchParams.get("format") || "post").toLowerCase();
      const forceTest = url.searchParams.get("forceTest") === "1";
      const result = await runEmergencyPublisher(env, new Date(), targetClientId, { format, forceTest, testId:url.searchParams.get("testId") || "" });
      return json({ ok: result.errors?.length ? false : true, targetClientId: targetClientId || null, ...result });
    }

    // Keep the Master access page independent from D1 and every downstream
    // integration. This route must remain usable during database quota/outage.
    if (url.pathname === "/api/master/error-center" || url.pathname === "/api/master/error-center/data") {
      const master = await resolveMasterSession(env, request).catch(() => null);
      if (!master) return json({ error: "unauthorized" }, 401);
      return handleErrorCenter(request, env, url);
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

    if (url.pathname.startsWith("/media/") && ["GET","HEAD"].includes(request.method)) {
      return mediaResponse(request, env, url);
    }

    if (url.pathname === "/api/whatsapp/webhook") {
      return handleWhatsAppWebhook(request, env, url, ctx);
    }

    // Contador de visitas do site (público, sem dados pessoais).
    if (url.pathname === "/api/site/hit" && request.method === "POST") {
      return handleSiteHit(request, env).catch(() => new Response(null, { status: 204 }));
    }

    if ((url.pathname === "/commercial-radar" || url.pathname === "/commercial-radar.html") && request.method === "GET") {
      const master = await resolveMasterSession(env, request).catch(() => null);
      if (!master) return json({ error: "unauthorized" }, 401);
      return asset(env, request, "/commercial-radar.html");
    }

    // CRM exclusivo da Flow Arts, sem rotas de publicação ou ações automáticas.
    if (url.pathname.startsWith("/api/master/commercial-radar")) {
      const master = await resolveMasterSession(env, request).catch(() => null);
      if (!master) return json({ error: "unauthorized" }, 401);
      return handleCommercialRadar(request, env, url);
    }

    // Radar de virais (ganchos que bombam no nicho de cada cliente). Só com login do Master.
    if (url.pathname.startsWith("/api/master/viral-radar")) {
      const master = await resolveMasterSession(env, request).catch(() => null);
      if (!master) return json({ error: "unauthorized" }, 401);
      const response = await handleViralRadarRoute(request, env, url);
      if (response) return response;
    }

    // Página do Facebook: o que sai no Instagram vai também para o Facebook (28/10). Só com login do Master.
    if (url.pathname.startsWith("/api/master/facebook-page")) {
      const master = await resolveMasterSession(env, request).catch(() => null);
      if (!master) return json({ error: "unauthorized" }, 401);
      const response = await handleFacebookPageRoute(request, env, url);
      if (response) return response;
    }

    // Resumo das visitas para o painel Master (login do Master).
    if (url.pathname === "/api/master/site-stats" && request.method === "GET") {
      const master = await resolveMasterSession(env, request).catch(() => null);
      if (!master) return json({ error: "unauthorized" }, 401);
      return json(await siteStats(env, url.searchParams.get("days") || 30));
    }

    // Caçador de clientes (empresas sem site no Google Maps). Só com login do Master.
    if (url.pathname === "/api/master/captador/access" || url.pathname === "/api/master/captador/daily") {
      const master = await resolveMasterSession(env, request).catch(() => null);
      if (!master) return json({ error: "unauthorized" }, 401);
      const response = await handleCaptadorMaster(request, env, url, listClients);
      if (response) return response;
    }

    // Tráfego pago (24/10): quem pode impulsionar e quem já conectou a conta de anúncios. Só com login do Master.
    if (url.pathname === "/api/master/ads") {
      const master = await resolveMasterSession(env, request).catch(() => null);
      if (!master) return json({ error: "unauthorized" }, 401);
      const response = await handleAdsMaster(request, env, url, listClients);
      if (response) return response;
    }

    // Reel feito à mão (Flow) enviado pelo Rodrigo; o cliente aprova no painel. Só com login do Master.
    if (url.pathname === "/api/master/manual-reel") {
      const master = await resolveMasterSession(env, request).catch(() => null);
      if (!master) return json({ error: "unauthorized" }, 401);
      const response = await handleManualReelMaster(request, env, url);
      if (response) return response;
    }

    // Gerar agora a campanha do dia com o Gemini (botão do Master / teste). Só com login do Master.
    // Biblioteca de artes de qualquer cliente pelo Master (?clientId=). Mesmas regras do painel do cliente.
    // Editor de Reels (10/12/2026): modelos do HyperFrames, vídeo montado no GitHub. Só com login do Master.
    if (url.pathname.startsWith("/api/master/reels-editor")) {
      const master = await resolveMasterSession(env, request).catch(() => null);
      if (!master) return json({ error: "unauthorized" }, 401);
      const response = await handleReelsEditorMaster(request, env, url);
      if (response) return response;
    }
    if (url.pathname.startsWith("/api/master/biblioteca")) {
      const master = await resolveMasterSession(env, request).catch(() => null);
      if (!master) return json({ error: "unauthorized" }, 401);
      const libClient = await getClientById(env, String(url.searchParams.get("clientId") || "")).catch(() => null);
      if (!libClient) return json({ ok: false, error: "client_invalid", message: "Escolha um cliente." }, 400);
      const response = await handleLibrary(request, env, url, libClient, "/api/master/biblioteca");
      if (response) return response;
    }

    // Foto para a campanha com texto (28/10): o GitHub pede a foto (IA grátis do Cloudflare, sem texto)
    // e escreve título, ícones e botão por código. Só com login do Master (sessão temporária do GitHub).
    if (url.pathname === "/api/master/foto" && request.method === "POST") {
      const master = await resolveMasterSession(env, request).catch(() => null);
      if (!master) return json({ error: "unauthorized" }, 401);
      const body = await request.json().catch(() => ({}));
      const prompt = String(body.prompt || "").trim().slice(0, 2000);
      if (!prompt) return json({ ok: false, error: "prompt_missing" }, 400);
      // 15/11/2026: a foto é sempre para um cliente, e só sai com "Gerar imagem por IA sozinho" ligado no Master.
      const fotoClient = await getClientById(env, String(body.clientId || "")).catch(() => null);
      if (!usesGeneratedImage(fotoClient)) return json({ ok: false, error: GENERATION_BLOCKED }, 403);
      try {
        const img = await cloudflareImage(env, prompt, body.aspect === "9:16" ? "9:16" : "4:5");
        return new Response(img.bytes, { headers: { "content-type": img.mime, "x-nexus-model": img.model || "", "cache-control": "no-store" } });
      } catch (error) {
        return json({ ok: false, error: String(error?.message || error).slice(0, 200) }, 502);
      }
    }

    // Conferência de defeito de uma foto (27/11/2026): o Rodrigo testa se a IA grátis pega pernas trocadas,
    // pessoa repetida, mãos deformadas e emenda. Só com login do Master. Não salva nada.
    if (url.pathname === "/api/master/conferir-foto" && request.method === "POST") {
      const master = await resolveMasterSession(env, request).catch(() => null);
      if (!master) return json({ error: "unauthorized" }, 401);
      const form = await request.formData().catch(() => null);
      const file = form?.get("image");
      if (!file || typeof file.arrayBuffer !== "function") return json({ ok: false, error: "image_missing" }, 400);
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!bytes.byteLength || bytes.byteLength > 12 * 1024 * 1024) return json({ ok: false, error: "image_invalid" }, 400);
      const { findDefects } = await import("./photo-zone.js");
      const { visionText, parseHasText } = await import("./art-frame.js");
      return json({ ok: true, ...(await findDefects(env, bytes, visionText, parseHasText)) });
    }

    // Gerar a campanha do dia (botão do Master / teste). Roda em segundo plano e grava o andamento;
    // GET na mesma rota mostra o resultado. POST .../gemini-teste gera 1 imagem e mostra o tempo e o erro.
    if (url.pathname === "/api/master/gemini-campanha" || url.pathname === "/api/master/gemini-teste") {
      const master = await resolveMasterSession(env, request).catch(() => null);
      if (!master) return json({ error: "unauthorized" }, 401);
      if (url.pathname === "/api/master/gemini-teste" && request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        return json(await testOneImage(env, String(body.aspect || "4:5")));
      }
      const params = request.method === "POST" ? await request.json().catch(() => ({})) : Object.fromEntries(url.searchParams);
      const clientId = String(params.clientId || "");
      const date = String(params.date || "");
      if (!geminiDailyClients({ GEMINI_DAILY_CLIENTS: clientId }).length || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return json({ ok: false, error: "cliente_ou_data_invalido" }, 400);
      if (request.method === "GET") return json({ ok: true, ...(await campaignStatus(env, clientId, date)) });
      // A requisição do navegador só segura 30 s de trabalho em segundo plano; o cron de 1 minuto
      // (até 15 min) pega o pedido da fila e gera.
      await queueCampaign(env, clientId, date);
      return json({ ok: true, queued: true, clientId, date, message: "Na fila: começa em até 1 minuto. Veja o andamento com GET nesta rota." });
    }

    // Subir conteúdo pronto do cliente (post, carrossel, Reels, Stories) com legenda pronta por nicho. Só com login do Master.
    if (url.pathname === "/api/master/upload" || url.pathname === "/api/master/caption" || url.pathname === "/api/master/legendas" || url.pathname === "/api/master/groups") {
      const master = await resolveMasterSession(env, request).catch(() => null);
      if (!master) return json({ error: "unauthorized" }, 401);
      const response = await handleMasterUpload(request, env, url);
      if (response) return response;
    }

    // Carrossel pronto enviado pelo Rodrigo; o cliente escolhe o dia e aprova no painel. Só com login do Master.
    if (url.pathname === "/api/master/manual-carousel") {
      const master = await resolveMasterSession(env, request).catch(() => null);
      if (!master) return json({ error: "unauthorized" }, 401);
      const response = await handleManualCarouselMaster(request, env, url);
      if (response) return response;
    }

    // Vitrine por nicho (só Flow Arts): qual Reel é o exemplo de cada tipo de negócio. Só com login do Master.
    if (url.pathname === "/api/master/showcase" || url.pathname.startsWith("/api/master/showcase/")) {
      const master = await resolveMasterSession(env, request).catch(() => null);
      if (!master) return json({ error: "unauthorized" }, 401);
      const response = (await handleShowcaseExtras(request, env, url)) || (await handleShowcaseMaster(request, env, url));
      if (response) return response;
    }

    // Reel automático: configuração e "criar um agora". Só com login do Master.
    if (url.pathname === "/api/master/animated-reel/auto") {
      const master = await resolveMasterSession(env, request).catch(() => null);
      if (!master) return json({ error: "unauthorized" }, 401);
      const response = await handleAutoReelMaster(request, env, url);
      if (response) return response;
    }

    // Reel animado por modelo (sem IA): o Rodrigo escreve as 5 cenas; o GitHub grava. Só com login do Master.
    if (url.pathname === "/api/master/animated-reel") {
      const master = await resolveMasterSession(env, request).catch(() => null);
      if (!master) return json({ error: "unauthorized" }, 401);
      const response = await handleAnimatedReelMaster(request, env, url);
      if (response) return response;
    }

    // Aba Marca e Novo cliente: logo, cores e palavra do botão. Só com login do Master.
    if (url.pathname === "/api/master/brand") {
      const master = await resolveMasterSession(env, request).catch(() => null);
      if (!master) return json({ error: "unauthorized" }, 401);
      return handleBrand(request, env, url);
    }

    // Lápis do Master: troca o nome que aparece, sem mexer no id. Só com login do Master.
    if (url.pathname === "/api/master/client-name") {
      const master = await resolveMasterSession(env, request).catch(() => null);
      if (!master) return json({ error: "unauthorized" }, 401);
      return handleClientName(request, env);
    }

    // Quadro "Postagens faltando". Só com login do Master.
    if (url.pathname === "/api/master/missing-posts" && request.method === "GET") {
      const master = await resolveMasterSession(env, request).catch(() => null);
      if (!master) return json({ error: "unauthorized" }, 401);
      return json(await missingPostsBoard(env));
    }

    // Avisos do início do Master: cliente sem post nos próximos 3 dias e Instagram que caiu. Só com login do Master.
    if (url.pathname === "/api/master/avisos" && request.method === "GET") {
      const master = await resolveMasterSession(env, request).catch(() => null);
      if (!master) return json({ error: "unauthorized" }, 401);
      const [semPost, instagram] = await Promise.all([clientsWithoutPosts(env), instagramPublishingHealth(env)]);
      // Falha de rede ou da própria Meta (5xx, limite) não é conta desligada: não assusta à toa.
      const caiu = (instagram.clients || []).filter(item => !item.accountMatches
        && /^(not_connected|http_40[013]|invalid_response|account_mismatch)$/.test(item.validation)).map(item => item.clientId);
      return json({ ok: true, semPost, instagramCaiu: caiu });
    }

    // Botão "Criar com agente (grátis)": uma arte por chamada. Só com login do Master.
    if (url.pathname === "/api/master/missing-posts/create" && request.method === "POST") {
      const master = await resolveMasterSession(env, request).catch(() => null);
      if (!master) return json({ error: "unauthorized" }, 401);
      const body = await request.json().catch(() => ({}));
      const out = await createAgentArt(env, body.clientId, body.date);
      return json(out, out.ok ? 200 : 400);
    }

    // Imagem por IA para clientes: liberação e limite por mês. Só com login do Master.
    if (url.pathname === "/api/master/ai-images/access") {
      const master = await resolveMasterSession(env, request).catch(() => null);
      if (!master) return json({ error: "unauthorized" }, 401);
      const response = await handleClientCampaignMaster(request, env, url, listClients);
      if (response) return response;
    }

    // Aviso no celular (notificação do painel). Só com login do Master.
    if (url.pathname.startsWith("/api/master/push/")) {
      const master = await resolveMasterSession(env, request).catch(() => null);
      if (!master) return json({ error: "unauthorized" }, 401);
      const response = await handlePushRoute(request, env, url);
      if (response) return response;
    }

    // 22/10 (Rodrigo): o CRM, o Caçador e os exemplos por nicho saíram do Master e foram para o
    // painel da Flow Arts, que é um cliente. Só o login do cliente Flow Arts usa estas rotas:
    // /api/portal/flow/<crm|prospects|showcase|push>/… chama a mesma lógica de antes.
    if (url.pathname.startsWith("/api/portal/flow/")) {
      const portal = await resolvePortalSession(env, request).catch(() => null);
      if (!portal || portal.clientId !== SHOWCASE_CLIENT) return json({ error: "unauthorized" }, 401);
      const rest = url.pathname.slice("/api/portal/flow/".length);
      if (!/^(crm|prospects|showcase|push|commercial-radar)(\/|$)/.test(rest)) return json({ error: "not_found" }, 404);
      const inner = new URL(url);
      inner.pathname = "/api/master/" + rest;
      const req = new Request(inner, request);
      let response = null;
      if (rest.startsWith("crm")) response = (await handleCrmSendRoute(req, env, inner)) || (await handleDailyRoute(req, env, inner)) || (await handleCrmRoute(req, env, inner));
      else if (rest.startsWith("prospects")) response = await handleProspectsRoute(req, env, inner);
      else if (rest.startsWith("showcase")) response = (await handleShowcaseExtras(req, env, inner)) || (await handleShowcaseMaster(req, env, inner));
      else if (rest.startsWith("push")) response = await handlePushRoute(req, env, inner);
      else if (rest.startsWith("commercial-radar")) response = await handleCommercialRadar(req, env, inner);
      return response || json({ error: "not_found" }, 404);
    }

    // CRM: contatos do WhatsApp pessoal do Rodrigo e retorno em 7 dias. Só com login do Master.
    if (url.pathname === "/api/master/crm" || url.pathname.startsWith("/api/master/crm/")) {
      const master = await resolveMasterSession(env, request).catch(() => null);
      if (!master) return json({ error: "unauthorized" }, 401);
      const sent = await handleCrmSendRoute(request, env, url);
      if (sent) return sent;
      const daily = await handleDailyRoute(request, env, url);
      if (daily) return daily;
      const response = await handleCrmRoute(request, env, url);
      if (response) return response;
    }

    if (url.pathname.startsWith("/api/master/prospects")) {
      const master = await resolveMasterSession(env, request).catch(() => null);
      if (!master) return json({ error: "unauthorized" }, 401);
      const response = await handleProspectsRoute(request, env, url);
      if (response) return response;
    }

    const facebookOAuthResponse = await handleFacebookCallback(env, request, url);
    if (facebookOAuthResponse) return facebookOAuthResponse;
    const instagramOAuthResponse = await handleInstagramOAuthCallback(env, request, url);
    if (instagramOAuthResponse) return instagramOAuthResponse;

    const giftResponse = await handleGiftRequest(request, env, url);
    if (giftResponse) return giftResponse;

    const instagramWebhookResponse = await handleInstagramWebhook(request, env, url, ctx);
    if (instagramWebhookResponse) return instagramWebhookResponse;
    const instagramComplianceResponse = await handleInstagramComplianceRequest(env, request, url);
    if (instagramComplianceResponse) return instagramComplianceResponse;

    const reelsEditorCallback = await handleReelsEditorCallback(request, env, url);
    if (reelsEditorCallback) return reelsEditorCallback;
    const socialFormatResponse = await handleSocialFormatRenderCallback(request, env, url);
    if (socialFormatResponse) return socialFormatResponse;
    const carouselRenderResponse = await handleCarouselRenderCallback(request, env, url);
    if (carouselRenderResponse) return carouselRenderResponse;
    const animatedReelResponse = await handleAnimatedReelCallback(request, env, url);
    if (animatedReelResponse) return animatedReelResponse;
    // Página pública da vitrine: /exemplo/<nicho> (link que vai na mensagem do caçador).
    const showcasePageResponse = await handleShowcasePage(request, env, url);
    if (showcasePageResponse) return showcasePageResponse;


    if (["GET", "HEAD"].includes(request.method) && ["/login", "/portal", "/portal.html"].includes(url.pathname)) {
      return asset(env, request, "/portal.html");
    }

    if (["GET", "HEAD"].includes(request.method) && ["/client-lite.js", "/client-lite.css"].includes(url.pathname)) {
      return asset(env, request, url.pathname);
    }

    const signupResponse = await handlePublicSignup(request, env, url);
    if (signupResponse) return signupResponse;

    if (url.pathname === "/api/auth/login" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const username = String(body?.username || "").trim();
      const password = String(body?.password || "");

      if (!username || !password) {
        return json({ ok: false, error: "username_and_password_required" }, 400);
      }

      // Auditoria 27/11/2026: a trava vem ANTES de conferir a senha. Antes, quem tentava adivinhar
      // podia continuar tentando e entrava se acertasse, mesmo bloqueado. A trava é por endereço (IP).
      // Se o D1 estiver fora do ar (limite diário), o login do Master continua funcionando.
      const lock = await loginRateLimitStatus(env, request, "login").catch(() => ({ allowed: true, retryAfter: 0 }));
      if (!lock.allowed) {
        return json(
          { ok: false, error: "too_many_login_attempts", retryAfter: lock.retryAfter },
          429,
          { "retry-after": String(lock.retryAfter) }
        );
      }

      if (await masterCredentialsValid(env, username, password)) {
        await clearLoginFailures(env, request, "login").catch(() => {});
        const session = await createMasterSession(env);
        return json({
          ok: true,
          role: "master",
          token: session.token,
          expiresAt: session.expiresAt,
          cookieName: "nexus_master",
          entryPath: "/api/master/console"
        }, 200, { "set-cookie": masterSessionCookie(session.token) });
      }

      const clientId = await authenticatePortalUser(env, username, password);
      if (clientId) {
        await clearLoginFailures(env, request, "login").catch(() => {});
        const session = await createPortalSession(env, clientId, {
          persistent: true,
          source: "unified-desktop"
        });
        return json({
          ok: true,
          role: "client",
          clientId,
          token: session.token,
          expiresAt: session.expiresAt,
          cookieName: "nexus_session",
          entryPath: "/portal.html?auth=1"
        }, 200, { "set-cookie": portalSessionCookie(session.token) });
      }

      const rate = await loginRateLimitStatus(env, request, "login");
      if (!rate.allowed) {
        return json(
          { ok: false, error: "too_many_login_attempts", retryAfter: rate.retryAfter },
          429,
          { "retry-after": String(rate.retryAfter) }
        );
      }

      await recordLoginFailure(env, request, "login");
      return json({ ok: false, error: "invalid_credentials" }, 401);
    }


    let masterResponse;
    try {
      masterResponse = await handleMaster(request, env, url);
    } catch (error) {
      if (url.pathname.startsWith("/api/master/") || url.pathname.startsWith("/master")) {
        const raw = String(error?.message || error || "");
        const d1Limited = /free tier daily row read limit|d1_daily_read_limit/i.test(raw);
        return json({
          ok: false,
          error: d1Limited ? "d1_daily_read_limit" : "master_request_failed",
          message: d1Limited
            ? "O painel Master está online, mas os dados do D1 estão temporariamente indisponíveis."
            : "O NEXUS não conseguiu concluir esta operação do Master."
        }, 503);
      }
      throw error;
    }
    if (masterResponse) return masterResponse;

    let videoRenderCallback;
    try { videoRenderCallback = await handleGitHubVideoRenderCallback(request, env, url); }
    catch (error) {
      if (!url.pathname.startsWith("/api/internal/video-") && !url.pathname.startsWith("/api/local-video-ingest/")) throw error;
      const code = String(error?.message || "video_callback_failed");
      console.error("video_callback_failed", { path: url.pathname, code: code.slice(0, 120) });
      return json({ ok: false, error: code, message: "O armazenamento/processamento do vídeo falhou." }, 502);
    }
    if (videoRenderCallback) return videoRenderCallback;

    let portalResponse;
    try { portalResponse = await handlePortalApi(request, env, url, ctx); }
    catch (error) {
      if (!url.pathname.startsWith("/api/portal/")) throw error;
      const raw = String(error?.message || error);
      const limited = /free tier daily row read limit|d1_daily_read_limit/i.test(raw);
      console.error("portal_request_failed", { path: url.pathname, code: limited ? "d1_daily_read_limit" : "portal_request_failed" });
      return json({ ok: false, error: limited ? "d1_daily_read_limit" : "portal_request_failed", message: limited
        ? "Os dados estão temporariamente indisponíveis pelo limite de leitura do D1. A lista vazia não representa ausência de registros."
        : "Não foi possível concluir a operação. Nenhum sucesso foi confirmado. Tente novamente." }, 503);
    }
    if (portalResponse) return portalResponse;

    if (url.pathname === "/health" || url.pathname === "/api/health") {
      return health(env);
    }

    if (url.pathname === "/api/instagram-publishing-health" && request.method === "GET") {
      // Consulta a Meta para cada cliente: sem login, qualquer um podia gastar o limite do Instagram.
      if (!(await internalOrMaster(request, env))) return json({ error: "unauthorized" }, 401);
      return json(await instagramPublishingHealth(env), 200);
    }

    if (url.pathname === "/api/autonomy-health" && request.method === "GET") {
      const detailed=url.searchParams.get("detail")==="1";
      if(detailed){
        const denied=requireAuth(request,env);
        if(denied)return denied;
      }
      // Health doubles as a bounded watchdog only when the cron heartbeat is stale.
      // Refresh the lightweight scheduler synchronously so the response immediately
      // exposes success/failure; drain one queued job asynchronously afterwards.
      const watchdog = await refreshSchedulerIfStale(env).catch(() => ({ kicked:false, reason:"watchdog_error" }));
      if (watchdog.kicked) {
        ctx.waitUntil(processDueJobs(env, new Date()).catch(() => null));
      }
      return autonomyHealth(env,detailed);
    }

    if (url.pathname === "/api/system/openai-routing" && request.method === "GET") {
      const denied = requireAuth(request, env);
      if (denied) return denied;
      const clientId = url.searchParams.get("clientId") || "";
      return json(openAIKeyStatus(env, clientId));
    }

    if (url.pathname === "/api/system/token-usage" && request.method === "GET") {
      const denied = requireAuth(request, env);
      if (denied) return denied;
      const clientId = url.searchParams.get("clientId") || "";
      if (!clientId) return json({ error: "client_id_required" }, 400);
      return json({ ok: true, usage: await tokenUsageToday(env, clientId) });
    }

    if (url.pathname === "/api/openai/responses") {
      return handleOpenAIResponses(request, env);
    }

    if (url.pathname.startsWith("/api/whatsapp/")) {
      // Aceita a chave interna (Bearer) ou o login do painel Master (cookie),
      // porque a aba WhatsApp do Master chama estas rotas pelo navegador.
      const master = await resolveMasterSession(env, request).catch(() => null);
      if (!master) return json({ error: "unauthorized" }, 401);
      const response = await handleWhatsAppProtected(request, env, url);
      if (response) return response;
    }

    if (url.pathname === "/api/state") {
      return handleState(request, env, url);
    }

    if (url.pathname.startsWith("/api/")) {
      return json({
        error: "not_migrated_yet",
        service: "Servidor Nexus",
        runtime: "cloudflare-workers",
        path: url.pathname
      }, 501);
    }

    if (env.ASSETS) {
      const response = await env.ASSETS.fetch(request);
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers: secureHeaders(response.headers) });
    }

    return json({
      ok: true,
      service: "Servidor Nexus",
      migrationMode: false,
      message: "Cloudflare runtime is online and operating independently."
    });
  }
};
