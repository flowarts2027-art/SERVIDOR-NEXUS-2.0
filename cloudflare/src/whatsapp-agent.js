import { knownCustomer, nexusClientIndex, phoneKey, CUSTOMER_TYPES } from "./whatsapp-known.js";
import { davidResponses } from "./openai.js";
import { knowledgePrompt, whatsappKnowledge } from "./whatsapp-knowledge.js";
import { addFromWhatsApp } from "./crm.js";
import {
  davidReply, buildAliceRequest, trustedMemory, NAME_AND_NICHE_RULES, downloadMedia, MEDIA_TYPES,
  mergeMemory, parseMemory, showTyping, sleep, typingDelayMs
} from "./whatsapp-alice.js";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store"
    }
  });
}

function textResponse(text, status = 200) {
  return new Response(String(text ?? ""), {
    status,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store"
    }
  });
}

function cleanPhone(value) {
  return String(value || "").replace(/\D/g, "").slice(0, 20);
}

function nowIso() {
  return new Date().toISOString();
}

function safeJson(value, fallback = {}) {
  try {
    return JSON.parse(String(value || ""));
  } catch {
    return fallback;
  }
}

function configStatus(env) {
  const required = {
    verifyToken: Boolean(String(env.WHATSAPP_VERIFY_TOKEN || "")),
    accessToken: Boolean(String(env.WHATSAPP_ACCESS_TOKEN || "")),
    phoneNumberId: Boolean(String(env.WHATSAPP_PHONE_NUMBER_ID || "")),
    appSecret: Boolean(String(env.WHATSAPP_APP_SECRET || "")),
    graphVersion: Boolean(String(env.WHATSAPP_GRAPH_VERSION || "")),
    clientId: Boolean(String(env.WHATSAPP_CLIENT_ID || ""))
  };
  return {
    configured: Object.values(required).every(Boolean),
    required,
    clientId: String(env.WHATSAPP_CLIENT_ID || ""),
    sendLimitPerHour: Math.max(1, Math.min(100, Number(env.WHATSAPP_SEND_LIMIT_PER_HOUR || 30)))
  };
}

export async function ensureWhatsAppSchema(env) {
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS whatsapp_contacts (
      id TEXT PRIMARY KEY,
      client_id TEXT NOT NULL,
      wa_id TEXT NOT NULL,
      display_name TEXT NOT NULL DEFAULT '',
      classification TEXT NOT NULL DEFAULT 'cliente',
      priority INTEGER NOT NULL DEFAULT 0,
      needs_human INTEGER NOT NULL DEFAULT 0,
      unread_count INTEGER NOT NULL DEFAULT 0,
      last_message_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(client_id, wa_id)
    )
  `).run();

  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS whatsapp_messages (
      id TEXT PRIMARY KEY,
      client_id TEXT NOT NULL,
      wa_id TEXT NOT NULL,
      provider_message_id TEXT,
      direction TEXT NOT NULL,
      message_type TEXT NOT NULL DEFAULT 'text',
      text TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'received',
      payload_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(provider_message_id)
    )
  `).run();

  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS whatsapp_drafts (
      id TEXT PRIMARY KEY,
      message_id TEXT NOT NULL,
      client_id TEXT NOT NULL,
      wa_id TEXT NOT NULL,
      classification TEXT NOT NULL DEFAULT 'cliente',
      priority INTEGER NOT NULL DEFAULT 0,
      needs_human INTEGER NOT NULL DEFAULT 0,
      reply_text TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).run();

  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS whatsapp_send_log (
      id TEXT PRIMARY KEY,
      client_id TEXT NOT NULL,
      wa_id TEXT NOT NULL,
      message_id TEXT,
      text_preview TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).run();

  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS whatsapp_settings (
      client_id TEXT PRIMARY KEY,
      auto_reply INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).run();

  // Coluna nova em base antiga: pausa o robô numa conversa (pessoa assumiu).
  try {
    await env.DB.prepare("ALTER TABLE whatsapp_contacts ADD COLUMN bot_paused INTEGER NOT NULL DEFAULT 0").run();
  } catch {
    // coluna já existe
  }
  // 16/12/2026: até quando a pausa vale. Passar para o Rodrigo pausa 15 min; resposta dele pausa 2 h; depois o
  // David volta sozinho. Pausa pelo botão do Master não tem prazo (coluna vazia).
  try {
    await env.DB.prepare("ALTER TABLE whatsapp_contacts ADD COLUMN bot_paused_until TEXT").run();
  } catch {
    // coluna já existe
  }
  // Tipo de cliente marcado pelo Rodrigo no Master ("streaming" ou vazio).
  try {
    await env.DB.prepare("ALTER TABLE whatsapp_contacts ADD COLUMN customer_type TEXT NOT NULL DEFAULT ''").run();
  } catch {
    // coluna já existe
  }
  // Memória da Alice sobre cada contato (nome, o que vende, cidade...).
  try {
    await env.DB.prepare("ALTER TABLE whatsapp_contacts ADD COLUMN memory_json TEXT NOT NULL DEFAULT '{}'").run();
  } catch {
    // coluna já existe
  }
  // Nome do contato editado pelo Rodrigo no Master (15/11/2026). O David só chama pelo nome se ele estiver aqui
  // ou se a pessoa disse o nome dela na conversa. O nome do perfil do WhatsApp nunca vale.
  try {
    await env.DB.prepare("ALTER TABLE whatsapp_contacts ADD COLUMN custom_name TEXT NOT NULL DEFAULT ''").run();
  } catch {
    // coluna já existe
  }

  // 17/12/2026 (Rodrigo: "o David demora e às vezes para de responder"): cada mensagem recebida guarda se já foi
  // respondida. Mensagens antigas ficam como 'done'; as novas entram como 'new'. Se o trabalho do webhook for
  // cortado no meio (limite de ~30 s da Cloudflare), o cron de 1 minuto termina a resposta.
  for (const sql of [
    "ALTER TABLE whatsapp_messages ADD COLUMN reply_state TEXT NOT NULL DEFAULT 'done'",
    "ALTER TABLE whatsapp_messages ADD COLUMN reply_started_at TEXT",
    "ALTER TABLE whatsapp_messages ADD COLUMN reply_attempts INTEGER NOT NULL DEFAULT 0"
  ]) {
    try { await env.DB.prepare(sql).run(); } catch { /* coluna já existe */ }
  }
  await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_wa_messages_reply ON whatsapp_messages(client_id, reply_state, created_at)").run();
  await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_wa_contacts_updated ON whatsapp_contacts(client_id, updated_at DESC)").run();
  await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_wa_messages_phone ON whatsapp_messages(client_id, wa_id, created_at DESC)").run();
  await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_wa_drafts_status ON whatsapp_drafts(client_id, status, created_at DESC)").run();
  await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_wa_send_log_created ON whatsapp_send_log(client_id, created_at DESC)").run();
}

function bytesToHex(bytes) {
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, "0")).join("");
}

function equalHex(a, b) {
  const left = String(a || "").toLowerCase();
  const right = String(b || "").toLowerCase();
  if (!left || left.length !== right.length) return false;
  let mismatch = 0;
  for (let i = 0; i < left.length; i += 1) mismatch |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return mismatch === 0;
}

async function validWebhookSignature(rawBody, signature, appSecret) {
  const provided = String(signature || "").replace(/^sha256=/i, "");
  if (!provided || !appSecret) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(String(appSecret)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signed = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody));
  return equalHex(bytesToHex(signed), provided);
}

function messageText(message) {
  if (message?.type === "text") return String(message?.text?.body || "");
  if (message?.type === "button") return String(message?.button?.text || "");
  if (message?.type === "image") return String(message?.image?.caption || "");
  if (message?.type === "interactive") {
    return String(
      message?.interactive?.button_reply?.title ||
      message?.interactive?.list_reply?.title ||
      ""
    );
  }
  return "";
}

function localTriage(text, clientId = "") {
  const value = String(text || "").toLowerCase();
  const urgent = /urgente|agora|parou|fora do ar|não funciona|nao funciona|problema|erro/.test(value);
  const lead = /preço|preco|valor|plano|quanto|quero|como funciona|exemplo|orçamento|orcamento/.test(value);
  const business = whatsappKnowledge(clientId)?.businessName || "da empresa";
  return {
    classification: urgent ? "urgente" : lead ? "lead" : "cliente",
    priority: urgent ? 90 : lead ? 70 : 45,
    // Sem IA não há resposta segura: sempre chama uma pessoa.
    needsHuman: true,
    fallback: true,
    reply: `Oi! Sou a assistente virtual ${business === "da empresa" ? business : "da " + business}. Recebi sua mensagem e uma pessoa da equipe vai te responder em breve.`,
    reason: urgent ? "palavra-chave de urgência detectada" : lead ? "sinal de intenção comercial" : "triagem inicial sem IA"
  };
}

const NON_TEXT_REPLY = "Por aqui eu só consigo ler mensagens de texto. Pode escrever o que você precisa? Se preferir, já aviso a equipe para te responder.";

function responseText(data) {
  if (typeof data?.output_text === "string") return data.output_text;
  for (const item of Array.isArray(data?.output) ? data.output : []) {
    for (const part of Array.isArray(item?.content) ? item.content : []) {
      if (typeof part?.text === "string") return part.text;
    }
  }
  return "";
}

function parseDraft(text, fallback) {
  const raw = String(text || "").trim().replace(/^\`\`\`json\s*/i, "").replace(/\`\`\`$/i, "");
  const parsed = safeJson(raw, null);
  if (!parsed || typeof parsed !== "object") return fallback;
  const allowed = new Set(["urgente", "lead", "cliente", "fornecedor", "pessoal", "ruido"]);
  return {
    classification: allowed.has(String(parsed.classification)) ? String(parsed.classification) : fallback.classification,
    priority: Math.max(0, Math.min(100, Number(parsed.priority ?? fallback.priority))),
    needsHuman: parsed.needsHuman === true,
    reply: String(parsed.reply || fallback.reply).slice(0, 1000),
    reason: String(parsed.reason || fallback.reason).slice(0, 300),
    fallback: false
  };
}

async function buildDraft(env, clientId, waId, displayName, inboundText) {
  const fallback = localTriage(inboundText, clientId);
  const historyResult = await env.DB.prepare(
    `SELECT direction,text,created_at FROM whatsapp_messages
     WHERE client_id=?1 AND wa_id=?2 ORDER BY created_at DESC LIMIT 20`
  ).bind(clientId, waId).all();

  const rows = [...(historyResult?.results || [])].reverse();
  const alreadyIntroduced = rows.some(row => row.direction === "outbound");
  const history = rows
    .map(row => `${row.direction === "outbound" ? "EMPRESA" : "CLIENTE"}: ${String(row.text || "").slice(0, 500)}`)
    .join("\n");

  const known = await knownCustomer(env, clientId, waId).catch(() => ({ prompt: "" }));
  const customRow = await env.DB.prepare("SELECT custom_name FROM whatsapp_contacts WHERE client_id=?1 AND wa_id=?2").bind(clientId, waId).first().catch(() => null);
  try {
    // David: só ele usa a chave da OpenAI do Master (15/11/2026).
    const data = await davidResponses(env, clientId, {
      input: [
        "Você é a assistente virtual de atendimento no WhatsApp desta empresa. Escreva em português do Brasil.",
        alreadyIntroduced
          ? "Você já se apresentou nesta conversa; não se apresente de novo."
          : "Esta é a primeira resposta: comece dizendo que é a assistente virtual da empresa.",
        "Seja simpática, direta e curta: no máximo 5 linhas e no máximo uma pergunta por mensagem.",
        "Use SOMENTE as informações abaixo. Nunca invente preço, prazo, desconto, resultado ou cliente.",
        "Objetivo: entender o negócio da pessoa, explicar o serviço certo e oferecer o exemplo grátis.",
        "Quando for passar para a pessoa responsável, avise na resposta que vai chamar essa pessoa.",
        "Classifique em exatamente uma categoria: urgente, lead, cliente, fornecedor, pessoal ou ruido.",
        'Responda SOMENTE JSON válido no formato {"classification":"lead","priority":70,"needsHuman":false,"reply":"...","reason":"..."}.',
        "",
        knowledgePrompt(clientId),
        "",
        known.prompt,
        NAME_AND_NICHE_RULES,
        `Nome confirmado: ${String(customRow?.custom_name || "").trim() || "nenhum (cumprimente sem nome)"}`,
        `Ramo confirmado: ${known.nexus?.niche || "nenhum (não cite ramo nenhum)"}`,
        `Nome no perfil do WhatsApp (só referência, NÃO é o nome da pessoa): ${displayName || "(vazio)"}`,
        "Histórico:",
        history || "(sem histórico anterior)",
        "Nova mensagem do cliente:",
        inboundText
      ].join("\n"),
      max_output_tokens: 400
    });
    return parseDraft(responseText(data), fallback);
  } catch {
    return fallback;
  }
}

// Alice (Gemini): ouve áudio, vê imagem, lembra do contato e responde em mensagens curtas.
// Devolve null se não der (sem chave, Gemini fora, áudio que não baixou): aí vale o caminho antigo.
async function buildAliceDraft(env, clientId, waId, displayName, text, message, rowId) {
  const type = String(message?.type || "");
  const fetcher = env.__whatsappFetch || fetch;
  let media = null;
  if (MEDIA_TYPES.has(type)) {
    media = await downloadMedia(env, message?.[type]?.id, fetcher).catch(() => null);
    if (!media) return null;
  }

  const historyResult = await env.DB.prepare(
    `SELECT direction,text,created_at FROM whatsapp_messages
     WHERE client_id=?1 AND wa_id=?2 AND id<>?3 ORDER BY created_at DESC LIMIT 20`
  ).bind(clientId, waId, rowId).all();
  const rows = [...(historyResult?.results || [])].reverse();
  const alreadyIntroduced = rows.some(row => row.direction === "outbound");
  const history = rows
    .map(row => `${row.direction === "outbound" ? "ALICE" : "CLIENTE"}: ${String(row.text || "").slice(0, 500)}`)
    .join("\n");
  const contact = await env.DB.prepare(
    "SELECT memory_json, custom_name FROM whatsapp_contacts WHERE client_id=?1 AND wa_id=?2"
  ).bind(clientId, waId).first();
  // 15/11/2026: o que a pessoa escreveu (inclui a mensagem de agora). Nome e negócio da memória só valem
  // se ela falou de si mesma; senão o David cumprimenta sem nome e sem ramo.
  const inboundResult = await env.DB.prepare(
    "SELECT text FROM whatsapp_messages WHERE client_id=?1 AND wa_id=?2 AND direction='inbound' ORDER BY created_at DESC LIMIT 200"
  ).bind(clientId, waId).all();
  const inboundTexts = (inboundResult?.results || []).map(row => String(row.text || ""));
  const memory = trustedMemory(parseMemory(contact?.memory_json), inboundTexts);
  const known = await knownCustomer(env, clientId, waId).catch(() => ({ prompt: "" }));
  const confirmedName = String(contact?.custom_name || "").trim() || String(memory.nome || "").trim();
  const confirmedNiche = String(known.nexus?.niche || "").trim() || String(memory.negocio || "").trim();

  const answer = await davidReply(env, clientId, buildAliceRequest({
    knowledge: knowledgePrompt(clientId),
    knownCustomer: known.prompt,
    memory, history, inboundText: text,
    mediaType: MEDIA_TYPES.has(type) ? type : "",
    media, displayName, alreadyIntroduced, confirmedName, confirmedNiche
  }), fetcher);

  // O que a Alice ouviu/viu fica no histórico (aparece no Master e ajuda a próxima resposta).
  if (MEDIA_TYPES.has(type)) {
    const label = type === "audio" ? "[áudio]" : "[imagem]";
    const seen = [label, answer.understood, text && type === "image" ? `(legenda: ${text})` : ""].filter(Boolean).join(" ");
    await env.DB.prepare("UPDATE whatsapp_messages SET text=?3 WHERE client_id=?1 AND id=?2")
      .bind(clientId, rowId, seen.slice(0, 4000)).run();
  }
  const learned = mergeMemory(memory, trustedMemory(answer.memory, [...inboundTexts, text, answer.understood]));
  await env.DB.prepare("UPDATE whatsapp_contacts SET memory_json=?3 WHERE client_id=?1 AND wa_id=?2")
    .bind(clientId, waId, JSON.stringify(learned)).run();
  return answer;
}

// Mensagem para outro número da mesma conta da Meta (ex.: o WhatsApp pessoal do Rodrigo) não é do robô.
export function numeroDoRobo(env, value) {
  const meu = String(env.WHATSAPP_PHONE_NUMBER_ID || "").trim();
  const destino = String(value?.metadata?.phone_number_id || "").trim();
  if (!meu || !destino) return true;   // sem dado para comparar: segue como antes
  return destino === meu;
}

async function storeInbound(env, clientId, value) {
  const contacts = new Map(
    (Array.isArray(value?.contacts) ? value.contacts : [])
      .map(contact => [String(contact?.wa_id || ""), String(contact?.profile?.name || "")])
  );

  const stored = [];
  const messages = Array.isArray(value?.messages) ? value.messages : [];
  for (const message of messages) {
    const waId = cleanPhone(message?.from);
    if (!waId) continue;
    const providerId = String(message?.id || "");
    const text = messageText(message);
    // Hora em que o Nexus recebeu (mesmo relógio das respostas enviadas):
    // mantém a conversa na ordem certa. A hora da Meta fica no payload_json.
    const createdAt = nowIso();
    const displayName = contacts.get(waId) || "";

    const rowId = providerId || `wa-in-${clientId}-${waId}-${Date.now()}`;
    const inserted = await env.DB.prepare(
      `INSERT OR IGNORE INTO whatsapp_messages(
        id,client_id,wa_id,provider_message_id,direction,message_type,text,status,payload_json,created_at,reply_state
      ) VALUES(?1,?2,?3,?4,'inbound',?5,?6,'received',?7,?8,'new')`
    ).bind(
      rowId, clientId, waId, providerId || null,
      String(message?.type || "unknown"),
      text.slice(0, 4000),
      JSON.stringify(message),
      createdAt
    ).run();

    if (!Number(inserted?.meta?.changes || 0)) continue;

    await env.DB.prepare(
      `INSERT INTO whatsapp_contacts(
        id,client_id,wa_id,display_name,unread_count,last_message_at,created_at,updated_at
      ) VALUES(?1,?2,?3,?4,1,?5,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
      ON CONFLICT(client_id,wa_id) DO UPDATE SET
        display_name=CASE WHEN excluded.display_name<>'' THEN excluded.display_name ELSE whatsapp_contacts.display_name END,
        unread_count=whatsapp_contacts.unread_count+1,
        last_message_at=excluded.last_message_at,
        updated_at=CURRENT_TIMESTAMP`
    ).bind(`wa-contact-${clientId}-${waId}`, clientId, waId, displayName, createdAt).run();
    stored.push(rowId);
  }
  return stored;
}

// 17/12/2026 (Rodrigo: "o David demora a responder e às vezes para"). O webhook tem só uns 30 s de trabalho
// depois de responder à Meta; IA lenta + "digitando…" passavam disso e a Cloudflare cortava a resposta no meio.
// Agora cada mensagem é "pega" uma vez (reply_state); o webhook tenta dentro do prazo e o cron de 1 minuto
// termina o que ficou para trás (até 3 tentativas, só mensagens dos últimos 15 minutos).
const WEBHOOK_BUDGET_MS = 24 * 1000;
const REPLY_STALE_MS = 2 * 60 * 1000;
const REPLY_RETRY_WINDOW_MS = 15 * 60 * 1000;
const REPLY_MAX_ATTEMPTS = 3;

async function claimInbound(env, clientId, rowId) {
  const result = await env.DB.prepare(
    `UPDATE whatsapp_messages SET reply_state='working',reply_started_at=?3,reply_attempts=reply_attempts+1
     WHERE client_id=?1 AND id=?2 AND direction='inbound' AND reply_attempts<?5
       AND (reply_state='new' OR (reply_state='working' AND reply_started_at<?4))`
  ).bind(clientId, rowId, nowIso(), new Date(Date.now() - REPLY_STALE_MS).toISOString(), REPLY_MAX_ATTEMPTS).run();
  return Number(result?.meta?.changes || 0) > 0;
}

async function finishInbound(env, clientId, rowId) {
  await env.DB.prepare("UPDATE whatsapp_messages SET reply_state='done' WHERE client_id=?1 AND id=?2").bind(clientId, rowId).run();
}

// Monta o rascunho do David para uma mensagem recebida e, com o robô ligado, responde.
export async function answerInbound(env, clientId, rowId, { deadline = 0 } = {}) {
  if (!(await claimInbound(env, clientId, rowId))) return { skipped: "not_claimed" };
  const row = await env.DB.prepare(
    "SELECT wa_id,provider_message_id,message_type,payload_json FROM whatsapp_messages WHERE client_id=?1 AND id=?2"
  ).bind(clientId, rowId).first();
  if (!row) return { skipped: "missing" };
  const waId = String(row.wa_id);
  const providerId = String(row.provider_message_id || "");
  const message = safeJson(row.payload_json, {});
  const text = messageText(message);
  const type = String(message?.type || row.message_type || "");
  const draftId = `wa-draft-${providerId || rowId}`;

  const existing = await env.DB.prepare(
    "SELECT status,reply_text,needs_human FROM whatsapp_drafts WHERE id=?1 AND client_id=?2"
  ).bind(draftId, clientId).first();
  if (existing) {
    // Rascunho pronto, mas o envio foi cortado antes de começar: manda agora (uma mensagem só).
    // 'sending' = já começou a mandar; não repete para o cliente não receber em dobro.
    if (existing.status === "pending" && existing.reply_text) {
      await autoReply(env, clientId, waId, {
        reply: existing.reply_text, needsHuman: Boolean(Number(existing.needs_human)), inboundMessageId: providerId
      }, draftId, { deadline });
    }
    await finishInbound(env, clientId, rowId);
    return { resumed: true };
  }

  const contact = await env.DB.prepare(
    "SELECT display_name FROM whatsapp_contacts WHERE client_id=?1 AND wa_id=?2"
  ).bind(clientId, waId).first();
  const displayName = String(contact?.display_name || "");

  // Quem escreve para o número da Flow entra no CRM (ou passa para "conversando").
  // Quem já é cliente (Nexus ou streaming) não vira lead.
  const alreadyClient = await knownCustomer(env, clientId, waId).catch(() => ({}));
  if (!alreadyClient.customerType && !alreadyClient.nexus) {
    await addFromWhatsApp(env, { phone: waId, name: displayName }).catch(() => null);
  }

  const nonText = { classification: "cliente", priority: 60, needsHuman: false, fallback: false,
    reply: NON_TEXT_REPLY, reason: `mensagem do tipo ${type || "desconhecido"}` };
  let draft = null;
  // David responde texto pela OpenAI; áudio e imagem pelo Gemini (15/11/2026).
  if (whatsappKnowledge(clientId) && (text || MEDIA_TYPES.has(type))) {
    draft = await buildAliceDraft(env, clientId, waId, displayName, text, message, rowId).catch(() => null);
  }
  if (!draft) {
    draft = text && !MEDIA_TYPES.has(type) ? await buildDraft(env, clientId, waId, displayName, text) : nonText;
  }
  draft.inboundMessageId = providerId;
  await env.DB.prepare(
    `INSERT OR IGNORE INTO whatsapp_drafts(
      id,message_id,client_id,wa_id,classification,priority,needs_human,reply_text,reason,status,created_at,updated_at
    ) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,'pending',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`
  ).bind(
    draftId,
    rowId, clientId, waId, draft.classification,
    draft.priority, draft.needsHuman ? 1 : 0,
    draft.reply, draft.reason
  ).run();

  await env.DB.prepare(
    `UPDATE whatsapp_contacts SET classification=?3,priority=?4,needs_human=CASE WHEN ?5=1 THEN 1 ELSE needs_human END,updated_at=CURRENT_TIMESTAMP
     WHERE client_id=?1 AND wa_id=?2`
  ).bind(clientId, waId, draft.classification, draft.priority, draft.needsHuman ? 1 : 0).run();

  const out = await autoReply(env, clientId, waId, draft, draftId, { deadline });
  await finishInbound(env, clientId, rowId);
  return out;
}

// Cron de 1 minuto: responde as mensagens que o webhook não terminou (corte de tempo ou erro).
let whatsappSchemaReady = false;
export async function retryWhatsAppReplies(env, { limit = 3 } = {}) {
  const clientId = String(env?.WHATSAPP_CLIENT_ID || "").trim();
  if (!clientId || !env?.DB) return { checked: 0 };
  if (!whatsappSchemaReady) {
    await ensureWhatsAppSchema(env);
    whatsappSchemaReady = true;
  }
  const rows = await env.DB.prepare(
    `SELECT id FROM whatsapp_messages
     WHERE client_id=?1 AND direction='inbound' AND reply_attempts<?5 AND created_at>?2
       AND (reply_state='new' OR (reply_state='working' AND reply_started_at<?3))
     ORDER BY created_at ASC LIMIT ?4`
  ).bind(
    clientId,
    new Date(Date.now() - REPLY_RETRY_WINDOW_MS).toISOString(),
    new Date(Date.now() - REPLY_STALE_MS).toISOString(),
    limit, REPLY_MAX_ATTEMPTS
  ).all();
  const ids = (rows?.results || []).map(r => String(r.id));
  const done = [];
  for (const id of ids) {
    try {
      await answerInbound(env, clientId, id);
      done.push(id);
    } catch (error) {
      console.warn("whatsapp_retry_failed", String(error?.message || error).slice(0, 140));
    }
  }
  return { checked: ids.length, answered: done.length };
}

// 16/12/2026 (Rodrigo: "tem hora que ele não responde"): passar para o Rodrigo pausava a conversa para sempre.
const PAUSA_HANDOFF_MS = 15 * 60 * 1000;  // David chamou o Rodrigo: espera 15 min por ele
const PAUSA_HUMANO_MS = 2 * 60 * 60 * 1000;  // o Rodrigo respondeu: o David fica fora 2 h

// Resposta automática: só com o robô ligado no painel, conversa não pausada
// e dentro do limite por hora. Ao passar para humano, o robô pausa a conversa.
async function autoReply(env, clientId, waId, draft, draftId, { deadline = 0 } = {}) {
  if (!(await autoReplyEnabled(env, clientId))) return { sent: false, reason: "auto_reply_off" };
  const contact = await env.DB.prepare(
    "SELECT bot_paused, bot_paused_until FROM whatsapp_contacts WHERE client_id=?1 AND wa_id=?2"
  ).bind(clientId, waId).first();
  if (Number(contact?.bot_paused || 0)) {
    const ate = Date.parse(String(contact?.bot_paused_until || ""));
    if (!Number.isFinite(ate) || ate > Date.now()) return { sent: false, reason: "bot_paused" };
    // 16/12/2026: a pausa venceu (o Rodrigo não respondeu a tempo ou já parou de responder): o David volta.
    await env.DB.prepare(
      "UPDATE whatsapp_contacts SET bot_paused=0,bot_paused_until=NULL,updated_at=CURRENT_TIMESTAMP WHERE client_id=?1 AND wa_id=?2"
    ).bind(clientId, waId).run();
  }
  // Começou a mandar: se o trabalho for cortado no meio, o cron não manda de novo (cliente não recebe em dobro).
  await env.DB.prepare(
    "UPDATE whatsapp_drafts SET status='sending',updated_at=CURRENT_TIMESTAMP WHERE id=?1 AND client_id=?2 AND status='pending'"
  ).bind(draftId, clientId).run();
  try {
    const parts = Array.isArray(draft.messages) && draft.messages.length ? draft.messages : [draft.reply];
    if (Array.isArray(draft.messages) && draft.messages.length) {
      // Jeito de gente: "digitando…", uma pausa por mensagem e 1 a 3 mensagens curtas.
      const fetcher = env.__whatsappFetch || fetch;
      for (let i = 0; i < parts.length; i += 1) {
        await showTyping(env, draft.inboundMessageId, fetcher);
        // Perto do limite de tempo do webhook, manda sem a pausa de "digitando…".
        const wait = typingDelayMs(parts[i], env);
        await sleep(deadline && Date.now() + wait > deadline ? 0 : wait, env);
        const last = i === parts.length - 1;
        await sendAndRecord(env, clientId, waId, parts[i], { draftId: last ? draftId : "", auto: true });
      }
    } else {
      await sendAndRecord(env, clientId, waId, draft.reply, { draftId, auto: true });
    }
  } catch (error) {
    await env.DB.prepare(
      "UPDATE whatsapp_drafts SET status='auto_failed',reason=?3,updated_at=CURRENT_TIMESTAMP WHERE id=?1 AND client_id=?2"
    ).bind(draftId, clientId, String(error?.message || error).slice(0, 300)).run();
    return { sent: false, reason: String(error?.message || error) };
  }
  if (draft.needsHuman) {
    await env.DB.prepare(
      "UPDATE whatsapp_contacts SET bot_paused=1,needs_human=1,bot_paused_until=?3,updated_at=CURRENT_TIMESTAMP WHERE client_id=?1 AND wa_id=?2"
    ).bind(clientId, waId, new Date(Date.now() + PAUSA_HANDOFF_MS).toISOString()).run();
  }
  return { sent: true };
}

async function autoReplyEnabled(env, clientId) {
  const row = await env.DB.prepare("SELECT auto_reply FROM whatsapp_settings WHERE client_id=?1").bind(clientId).first();
  return Number(row?.auto_reply || 0) === 1;
}

async function setAutoReply(env, clientId, enabled) {
  await env.DB.prepare(
    `INSERT INTO whatsapp_settings(client_id,auto_reply,updated_at) VALUES(?1,?2,CURRENT_TIMESTAMP)
     ON CONFLICT(client_id) DO UPDATE SET auto_reply=excluded.auto_reply,updated_at=CURRENT_TIMESTAMP`
  ).bind(clientId, enabled ? 1 : 0).run();
}

export async function handleWhatsAppWebhook(request, env, url, ctx) {
  if (request.method === "GET") {
    const mode = url.searchParams.get("hub.mode") || "";
    const token = url.searchParams.get("hub.verify_token") || "";
    const challenge = url.searchParams.get("hub.challenge") || "";
    if (mode === "subscribe" && token && token === String(env.WHATSAPP_VERIFY_TOKEN || "")) {
      return textResponse(challenge, 200);
    }
    return json({ error: "whatsapp_webhook_verification_failed" }, 403);
  }

  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const appSecret = String(env.WHATSAPP_APP_SECRET || "");
  if (!appSecret) return json({ error: "whatsapp_app_secret_not_configured" }, 503);

  const rawBody = await request.text();
  const valid = await validWebhookSignature(
    rawBody,
    request.headers.get("x-hub-signature-256"),
    appSecret
  );
  if (!valid) return json({ error: "invalid_webhook_signature" }, 401);

  const body = safeJson(rawBody, {});
  const clientId = String(env.WHATSAPP_CLIENT_ID || "").trim();
  if (!clientId) return json({ error: "whatsapp_client_id_not_configured" }, 503);

  await ensureWhatsAppSchema(env);
  const deadline = Date.now() + WEBHOOK_BUDGET_MS;
  const work = (async () => {
    for (const entry of Array.isArray(body?.entry) ? body.entry : []) {
      for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
        if (change?.field !== "messages") continue;
        // 20/12/2026 (Rodrigo: "o robô está com os dois WhatsApp"): o 21 96481-6185 dele está na mesma conta da Meta
        // (Caixa de Entrada do Business Suite) e as mensagens dele chegavam aqui. Só vale o número do robô.
        if (!numeroDoRobo(env, change?.value)) continue;
        const stored = await storeInbound(env, clientId, change?.value || {});
        await storeDeliveryStatuses(env, clientId, change?.value || {});
        for (const rowId of stored) {
          // Sem tempo para começar outra resposta: o cron de 1 minuto responde.
          if (Date.now() > deadline - 8000) break;
          await answerInbound(env, clientId, rowId, { deadline }).catch(error =>
            console.warn("whatsapp_answer_failed", String(error?.message || error).slice(0, 140)));
        }
      }
    }
  })();

  if (ctx?.waitUntil) ctx.waitUntil(work);
  else await work;

  return json({ ok: true });
}

// Retorno de entrega da Meta (16/11/2026): o aviso de arte saiu aceito, mas não chegou ao Eduardo (Adimax)
// e o Nexus não guardava o motivo. Agora guarda em payload_json.delivery: enviada, entregue, lida ou falhou
// (com o código e o motivo da Meta). Não muda o campo status (sent_auto etc.). Nunca volta de "lida" para "entregue".
const DELIVERY_RANK = { sent: 1, delivered: 2, read: 3, failed: 4 };

export function deliveryFromStatus(item = {}) {
  const status = String(item?.status || "").toLowerCase();
  if (!DELIVERY_RANK[status]) return null;
  const error = Array.isArray(item?.errors) ? item.errors[0] : null;
  const ts = Number(item?.timestamp || 0);
  return {
    status,
    at: ts ? new Date(ts * 1000).toISOString() : nowIso(),
    ...(error ? {
      code: error.code ?? null,
      title: String(error.title || "").slice(0, 160),
      message: String(error.message || "").slice(0, 200),
      details: String(error.error_data?.details || "").slice(0, 300)
    } : {})
  };
}

export async function storeDeliveryStatuses(env, clientId, value = {}) {
  const statuses = Array.isArray(value?.statuses) ? value.statuses : [];
  for (const item of statuses) {
    const providerId = String(item?.id || "");
    const delivery = deliveryFromStatus(item);
    if (!providerId || !delivery) continue;
    const row = await env.DB.prepare(
      "SELECT id,payload_json FROM whatsapp_messages WHERE client_id=?1 AND provider_message_id=?2 AND direction='outbound' LIMIT 1"
    ).bind(clientId, providerId).first();
    if (!row) {
      // Mensagem que não saiu pelo Nexus (ex.: teste pela Meta, 16/11/2026): guarda só a falha, para ver o motivo.
      if (delivery.status === "failed") {
        await env.DB.prepare(
          `CREATE TABLE IF NOT EXISTS whatsapp_delivery_failures (
            provider_message_id TEXT PRIMARY KEY, wa_id TEXT NOT NULL DEFAULT '', delivery_json TEXT NOT NULL, created_at TEXT NOT NULL
          )`
        ).run();
        await env.DB.prepare(
          "INSERT OR REPLACE INTO whatsapp_delivery_failures(provider_message_id,wa_id,delivery_json,created_at) VALUES(?1,?2,?3,?4)"
        ).bind(providerId, cleanPhone(item?.recipient_id || ""), JSON.stringify(delivery), nowIso()).run();
        console.warn("whatsapp_delivery_failed", JSON.stringify({ code: delivery.code, title: delivery.title, details: delivery.details }));
      }
      continue;
    }
    const payload = safeJson(row.payload_json || "{}", {}) || {};
    const current = payload.delivery || null;
    if (current && (DELIVERY_RANK[current.status] || 0) > DELIVERY_RANK[delivery.status]) continue;
    payload.delivery = delivery;
    await env.DB.prepare("UPDATE whatsapp_messages SET payload_json=?2 WHERE id=?1").bind(row.id, JSON.stringify(payload)).run();
    if (delivery.status === "failed") {
      console.warn("whatsapp_delivery_failed", JSON.stringify({ code: delivery.code, title: delivery.title, details: delivery.details }));
    }
  }
}

// Mensagem modelo aprovada pela Meta (obrigatória fora da janela de 24 h).
function templatePayload(template) {
  const params = (Array.isArray(template?.params) ? template.params : []).map(text => ({ type: "text", text: String(text || "").slice(0, 60) || "-" }));
  return {
    name: String(template?.name || ""),
    language: { code: String(template?.lang || "pt_BR") },
    ...(params.length ? { components: [{ type: "body", parameters: params }] } : {})
  };
}

async function sendText(env, to, text, template = null) {
  const version = String(env.WHATSAPP_GRAPH_VERSION || "").trim();
  const phoneNumberId = String(env.WHATSAPP_PHONE_NUMBER_ID || "").trim();
  const token = String(env.WHATSAPP_ACCESS_TOKEN || "").trim();
  if (!version || !phoneNumberId || !token) throw new Error("whatsapp_send_not_configured");
  const fetcher = env.__whatsappFetch || fetch;

  const response = await fetcher(
    `https://graph.facebook.com/${encodeURIComponent(version)}/${encodeURIComponent(phoneNumberId)}/messages`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json"
      },
      body: JSON.stringify(template ? {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to,
        type: "template",
        template: templatePayload(template)
      } : {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to,
        type: "text",
        text: { preview_url: false, body: text }
      }),
      signal: AbortSignal.timeout(15000)
    }
  );

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    // Guarda a recusa completa da Meta (tipo, códigos, mensagem e detalhes),
    // sem token nem texto do cliente, para o painel mostrar o motivo real.
    const meta = data?.error || {};
    const parts = [
      meta.type, meta.code && `code=${meta.code}`, meta.error_subcode && `sub=${meta.error_subcode}`,
      meta.message, meta.error_user_title, meta.error_user_msg, meta.error_data?.details
    ].filter(Boolean).map(x => String(x).replace(/\s+/g, " ").trim());
    const detail = [...new Set(parts)].join(" | ").slice(0, 280);
    const error = new Error(`whatsapp_http_${response.status}${detail ? ": " + detail : ""}`);
    error.status = response.status;
    error.metaCode = meta.code || null;
    throw error;
  }
  return data;
}

// Envia (manual ou automático) respeitando o limite por hora e registra tudo no D1.
export async function sendAndRecord(env, clientId, to, text, { draftId = "", auto = false, template = null, source = "" } = {}) {
  const limit = configStatus(env).sendLimitPerHour;
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS total FROM whatsapp_send_log WHERE client_id=?1 AND created_at>=datetime('now','-1 hour')"
  ).bind(clientId).first();
  if (Number(row?.total || 0) >= limit) {
    const error = new Error("whatsapp_hourly_send_limit_reached");
    error.status = 429;
    error.limit = limit;
    throw error;
  }

  const result = await sendText(env, to, text, template);
  const providerId = String(result?.messages?.[0]?.id || "");
  const id = providerId || `wa-out-${clientId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  await env.DB.prepare(
    `INSERT OR IGNORE INTO whatsapp_messages(
      id,client_id,wa_id,provider_message_id,direction,message_type,text,status,payload_json,created_at
    ) VALUES(?1,?2,?3,?4,'outbound',?9,?5,?6,?7,?8)`
  ).bind(id, clientId, to, providerId || null, text, auto ? "sent_auto" : source === "crm" ? "sent_crm" : "sent", JSON.stringify(result), nowIso(), template ? "template" : "text").run();
  // Quem recebeu do CRM aparece na aba WhatsApp, para a resposta cair na conversa certa.
  if (source === "crm") {
    await env.DB.prepare(
      `INSERT INTO whatsapp_contacts(id,client_id,wa_id,display_name,unread_count,last_message_at,created_at,updated_at)
       VALUES(?1,?2,?3,'',0,?4,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
       ON CONFLICT(client_id,wa_id) DO UPDATE SET updated_at=CURRENT_TIMESTAMP`
    ).bind(`wa-contact-${clientId}-${to}`, clientId, to, nowIso()).run();
  }

  await env.DB.prepare(
    `INSERT INTO whatsapp_send_log(id,client_id,wa_id,message_id,text_preview,created_at)
     VALUES(?1,?2,?3,?4,?5,CURRENT_TIMESTAMP)`
  ).bind(`wa-log-${Date.now()}-${Math.random().toString(36).slice(2,8)}`, clientId, to, providerId, text.slice(0, 120)).run();

  if (draftId) {
    await env.DB.prepare(
      "UPDATE whatsapp_drafts SET status=?3,updated_at=CURRENT_TIMESTAMP WHERE id=?1 AND client_id=?2"
    ).bind(String(draftId), clientId, auto ? "auto_sent" : "sent").run();
  }
  return { providerMessageId: providerId || null };
}

// Última mensagem que a pessoa mandou para o número da Flow (qualquer variante do número).
export async function lastInboundAt(env, clientId, phones = []) {
  const list = [...new Set(phones.map(cleanPhone).filter(Boolean))].slice(0, 4);
  if (!list.length) return null;
  await ensureWhatsAppSchema(env);
  const marks = list.map((_, i) => "?" + (i + 2)).join(",");
  const row = await env.DB.prepare(
    `SELECT wa_id, MAX(created_at) AS at FROM whatsapp_messages WHERE client_id=?1 AND direction='inbound' AND wa_id IN (${marks}) GROUP BY wa_id ORDER BY at DESC LIMIT 1`
  ).bind(clientId, ...list).first();
  return row?.at ? { waId: row.wa_id, at: row.at } : null;
}

export async function handleWhatsAppProtected(request, env, url) {
  if (!url.pathname.startsWith("/api/whatsapp/") || url.pathname === "/api/whatsapp/webhook") {
    return null;
  }

  await ensureWhatsAppSchema(env);
  const clientId = String(env.WHATSAPP_CLIENT_ID || "").trim();

  // Diagnóstico do número na Meta (só leitura): mostra se ele está ativo na
  // Cloud API, o nome aprovado e o limite. Não expõe token.
  if (url.pathname === "/api/whatsapp/number-check" && request.method === "GET") {
    const version = String(env.WHATSAPP_GRAPH_VERSION || "").trim();
    const phoneNumberId = String(env.WHATSAPP_PHONE_NUMBER_ID || "").trim();
    const token = String(env.WHATSAPP_ACCESS_TOKEN || "").trim();
    if (!version || !phoneNumberId || !token) return json({ ok: false, error: "whatsapp_send_not_configured" }, 503);
    const fields = "display_phone_number,verified_name,code_verification_status,status,platform_type,name_status,quality_rating,account_mode,messaging_limit_tier,throughput";
    const response = await fetch(
      `https://graph.facebook.com/${encodeURIComponent(version)}/${encodeURIComponent(phoneNumberId)}?fields=${fields}`,
      { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) }
    ).catch(error => ({ ok: false, status: 0, json: async () => ({ error: { message: String(error?.message || error) } }) }));
    const data = await response.json().catch(() => ({}));
    // 17/12/2026 (Rodrigo: "o WhatsApp não está mostrando a imagem que eu escolhi"): mostra a foto e o recado
    // que a Meta tem no perfil comercial do número (só leitura).
    let profile = null;
    if (response.ok) {
      const profileRes = await fetch(
        `https://graph.facebook.com/${encodeURIComponent(version)}/${encodeURIComponent(phoneNumberId)}/whatsapp_business_profile?fields=profile_picture_url,about,description,vertical,websites`,
        { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) }
      ).catch(() => null);
      const profileData = profileRes ? await profileRes.json().catch(() => ({})) : {};
      const item = Array.isArray(profileData?.data) ? profileData.data[0] || {} : {};
      profile = profileRes?.ok
        ? { hasPicture: Boolean(item.profile_picture_url), pictureUrl: item.profile_picture_url || "", about: item.about || "", vertical: item.vertical || "", websites: item.websites || [] }
        : { error: String(profileData?.error?.message || "profile_unavailable").slice(0, 200) };
    }
    return json({
      ok: Boolean(response.ok),
      httpStatus: response.status,
      phoneNumberIdEnd: phoneNumberId.slice(-4),
      graphVersion: version,
      number: response.ok ? data : null,
      profile,
      error: response.ok ? null : { code: data?.error?.code || null, subcode: data?.error?.error_subcode || null, message: String(data?.error?.message || "").slice(0, 200) }
    }, response.ok ? 200 : 502);
  }

  if (url.pathname === "/api/whatsapp/status" && request.method === "GET") {
    const counts = clientId
      ? await env.DB.prepare(
          `SELECT
            (SELECT COUNT(*) FROM whatsapp_contacts WHERE client_id=?1) AS contacts,
            (SELECT COUNT(*) FROM whatsapp_drafts WHERE client_id=?1 AND status='pending') AS pending_drafts,
            (SELECT COUNT(*) FROM whatsapp_messages WHERE client_id=?1) AS messages`
        ).bind(clientId).first()
      : {};
    const autoReplyOn = clientId ? await autoReplyEnabled(env, clientId) : false;
    // Últimas falhas de entrega avisadas pela Meta (16/11/2026), com o código e o motivo.
    const failRows = await env.DB.prepare(
      `SELECT provider_message_id AS id, json_extract(payload_json,'$.delivery') AS delivery, created_at FROM whatsapp_messages
       WHERE direction='outbound' AND json_extract(payload_json,'$.delivery.status')='failed'
       ORDER BY created_at DESC LIMIT 5`
    ).all().catch(() => ({ results: [] }));
    const extraRows = await env.DB.prepare(
      "SELECT provider_message_id AS id, delivery_json AS delivery, created_at FROM whatsapp_delivery_failures ORDER BY created_at DESC LIMIT 5"
    ).all().catch(() => ({ results: [] }));
    const lastDeliveryFailures = [...(failRows?.results || []), ...(extraRows?.results || [])]
      .map(r => ({ id: String(r.id || "").slice(-12), at: r.created_at, delivery: safeJson(r.delivery, null) }))
      .sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 5);
    return json({ ok: true, ...configStatus(env), autoReply: autoReplyOn, lastDeliveryFailures, counts: {
      contacts: Number(counts?.contacts || 0),
      pendingDrafts: Number(counts?.pending_drafts || 0),
      messages: Number(counts?.messages || 0)
    }});
  }

  if (!clientId) return json({ error: "whatsapp_client_id_not_configured" }, 503);

  if (url.pathname === "/api/whatsapp/inbox" && request.method === "GET") {
    const limit = Math.max(1, Math.min(100, Number(url.searchParams.get("limit") || 30)));
    // Ordem da lista (pedido do Rodrigo, 15/11/2026): igual ao WhatsApp. Só a hora da última mensagem (recebida ou enviada),
    // a mais recente em primeiro, sem grupos. As etiquetas "Precisa de você" e "novas" aparecem, mas não mudam a ordem.
    // Abrir a conversa não muda a hora da última mensagem, então não empurra a conversa para o topo.
    const rows = await env.DB.prepare(
      `SELECT c.wa_id,c.display_name,c.classification,c.priority,c.needs_human,c.bot_paused,c.unread_count,
              c.last_message_at,c.updated_at,c.customer_type,c.custom_name,c.memory_json,
              COALESCE((SELECT MAX(m.created_at) FROM whatsapp_messages m WHERE m.client_id=c.client_id AND m.wa_id=c.wa_id),
                       c.last_message_at,c.updated_at) AS last_at,
              (SELECT m.text FROM whatsapp_messages m WHERE m.client_id=c.client_id AND m.wa_id=c.wa_id
               ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1) AS last_text,
              (SELECT m.direction FROM whatsapp_messages m WHERE m.client_id=c.client_id AND m.wa_id=c.wa_id
               ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1) AS last_direction
       FROM whatsapp_contacts c WHERE c.client_id=?1
       ORDER BY REPLACE(REPLACE(last_at,'T',' '),'Z','') DESC LIMIT ?2`
    ).bind(clientId, limit).all();
    const index = await nexusClientIndex(env).catch(() => new Map());
    const items = (rows?.results || []).map(row => {
      const nexus = index.get(phoneKey(row.wa_id));
      const { memory_json: memoryJson, ...rest } = row;
      return { ...rest, customer_type: row.customer_type || "", custom_name: String(row.custom_name || ""), memory: parseMemory(memoryJson), nexus_client: nexus ? nexus.name : "" };
    });
    return json({ ok: true, items });
  }

  if (url.pathname === "/api/whatsapp/messages" && request.method === "GET") {
    const waId = cleanPhone(url.searchParams.get("phone"));
    if (!waId) return json({ error: "phone_required" }, 400);
    const limit = Math.max(1, Math.min(100, Number(url.searchParams.get("limit") || 50)));
    const rows = await env.DB.prepare(
      `SELECT id,direction,message_type,text,status,created_at,
              CASE WHEN direction='outbound' THEN json_extract(payload_json,'$.delivery') END AS delivery
       FROM whatsapp_messages WHERE client_id=?1 AND wa_id=?2
       ORDER BY created_at DESC LIMIT ?3`
    ).bind(clientId, waId, limit).all();
    const items = (rows?.results || []).map(({ delivery, ...rest }) => ({ ...rest, delivery: delivery ? safeJson(delivery, null) : null }));
    return json({ ok: true, phone: waId, items: items.reverse() });
  }

  if (url.pathname === "/api/whatsapp/drafts" && request.method === "GET") {
    const status = String(url.searchParams.get("status") || "pending");
    const phone = cleanPhone(url.searchParams.get("phone") || "");
    const rows = phone
      ? await env.DB.prepare(
        `SELECT id,message_id,wa_id,classification,priority,needs_human,reply_text,reason,status,created_at
         FROM whatsapp_drafts WHERE client_id=?1 AND status=?2 AND wa_id=?3
         ORDER BY created_at DESC LIMIT 5`
      ).bind(clientId, status, phone).all()
      : await env.DB.prepare(
        `SELECT id,message_id,wa_id,classification,priority,needs_human,reply_text,reason,status,created_at
         FROM whatsapp_drafts WHERE client_id=?1 AND status=?2
         ORDER BY priority DESC, created_at DESC LIMIT 100`
      ).bind(clientId, status).all();
    return json({ ok: true, items: rows?.results || [] });
  }

  if (url.pathname === "/api/whatsapp/send" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    if (body?.confirmed !== true) {
      return json({ error: "human_confirmation_required" }, 409);
    }

    const to = cleanPhone(body?.to);
    const text = String(body?.text || "").trim();
    if (to.length < 10 || to.length > 15) return json({ error: "invalid_phone" }, 400);
    if (!text) return json({ error: "text_required" }, 400);
    if (text.length > 4096) return json({ error: "text_too_long" }, 400);

    try {
      const result = await sendAndRecord(env, clientId, to, text, { draftId: body?.draftId, auto: false });
      // Uma pessoa respondeu: o robô sai dessa conversa até ser religado.
      await env.DB.prepare(
        "UPDATE whatsapp_contacts SET bot_paused=1,unread_count=0,bot_paused_until=?3,updated_at=CURRENT_TIMESTAMP WHERE client_id=?1 AND wa_id=?2"
      ).bind(clientId, to, new Date(Date.now() + PAUSA_HUMANO_MS).toISOString()).run();
      return json({ ok: true, to, providerMessageId: result.providerMessageId });
    } catch (error) {
      return json({ error: String(error?.message || error), limit: error?.limit }, Number(error?.status || 502));
    }
  }

  if (url.pathname === "/api/whatsapp/settings" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    if (typeof body?.autoReply !== "boolean") return json({ error: "auto_reply_boolean_required" }, 400);
    await setAutoReply(env, clientId, body.autoReply);
    return json({ ok: true, autoReply: body.autoReply });
  }

  if (url.pathname === "/api/whatsapp/contact" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const waId = cleanPhone(body?.phone);
    if (!waId) return json({ error: "phone_required" }, 400);
    const fields = [];
    const values = [clientId, waId];
    if (typeof body?.botPaused === "boolean") {
      values.push(body.botPaused ? 1 : 0);
      fields.push(`bot_paused=?${values.length}`, "bot_paused_until=NULL");  // botão do Master: sem prazo
      if (!body.botPaused) fields.push("needs_human=0");
    }
    if (body?.read === true) fields.push("unread_count=0");
    if (typeof body?.customerType === "string") {
      if (!CUSTOMER_TYPES.has(body.customerType)) return json({ error: "invalid_customer_type" }, 400);
      values.push(body.customerType);
      fields.push(`customer_type=?${values.length}`);
    }
    if (typeof body?.name === "string") {
      values.push(body.name.replace(/\s+/g, " ").trim().slice(0, 80));
      fields.push(`custom_name=?${values.length}`);
    }
    if (body?.clearMemory === true) fields.push("memory_json='{}'");
    if (!fields.length) return json({ error: "nothing_to_update" }, 400);
    const result = await env.DB.prepare(
      `UPDATE whatsapp_contacts SET ${fields.join(",")},updated_at=CURRENT_TIMESTAMP WHERE client_id=?1 AND wa_id=?2`
    ).bind(...values).run();
    if (!Number(result?.meta?.changes || 0)) return json({ error: "contact_not_found" }, 404);
    return json({ ok: true });
  }

  return json({ error: "not_found" }, 404);
}

export function whatsappConfigStatus(env) {
  return configStatus(env);
}
