import { freeChat, providerOrder } from "./free-llm.js";
// Alice: a atendente do WhatsApp com o Gemini (pedido do Rodrigo, 28/10/2026).
// - Ouve áudio e entende imagem (o Gemini recebe o arquivo direto, sem outra ferramenta).
// - Parece gente: mostra "digitando…", espera um pouco antes de cada mensagem e manda
//   2 ou 3 mensagens curtas em vez de um textão.
// - Lembra do cliente (nome, o que vende, cidade...) entre as conversas.
// Usa a mesma chave GEMINI_API_KEY das imagens (plano grátis do Google: tem limite de uso).
// Desligar e voltar para o ChatGPT: variável WHATSAPP_AI=openai na Cloudflare.

const API = "https://generativelanguage.googleapis.com/v1beta/models/";
const DEFAULT_MODEL = "gemini-2.5-flash";
const MAX_MEDIA_BYTES = 8 * 1024 * 1024;
const MEMORY_KEYS = ["nome", "negocio", "cidade", "vendePara", "interesse", "observacao"];
const CLASSIFICATIONS = new Set(["urgente", "lead", "cliente", "fornecedor", "pessoal", "ruido"]);

export const MEDIA_TYPES = new Set(["audio", "image"]);

export function aliceEnabled(env) {
  if (String(env?.WHATSAPP_AI || "").trim().toLowerCase() === "openai") return false;
  return Boolean(String(env?.GEMINI_API_KEY || "").trim());
}

function graphBase(env) {
  const version = String(env?.WHATSAPP_GRAPH_VERSION || "").trim();
  return version ? `https://graph.facebook.com/${encodeURIComponent(version)}/` : "";
}

function bytesToBase64(bytes) {
  let out = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    out += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
  }
  return btoa(out);
}

// Baixa o áudio ou a imagem que o cliente mandou (a Meta exige o token nos dois pedidos).
export async function downloadMedia(env, mediaId, fetcher = fetch) {
  const base = graphBase(env);
  const token = String(env?.WHATSAPP_ACCESS_TOKEN || "").trim();
  if (!base || !token || !mediaId) return null;
  const auth = { authorization: `Bearer ${token}` };
  const metaRes = await fetcher(base + encodeURIComponent(String(mediaId)), { headers: auth, signal: AbortSignal.timeout(15000) });
  const meta = await metaRes.json().catch(() => ({}));
  if (!metaRes.ok || !meta?.url) return null;
  if (Number(meta.file_size || 0) > MAX_MEDIA_BYTES) return null;
  const fileRes = await fetcher(String(meta.url), { headers: auth, signal: AbortSignal.timeout(20000) });
  if (!fileRes.ok) return null;
  const bytes = new Uint8Array(await fileRes.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_MEDIA_BYTES) return null;
  const mimeType = String(meta.mime_type || fileRes.headers.get("content-type") || "").split(";")[0].trim() || "application/octet-stream";
  return { mimeType, data: bytesToBase64(bytes) };
}

export function parseMemory(value) {
  try {
    const parsed = JSON.parse(String(value || "{}"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

// Junta o que a Alice já sabia com o que aprendeu agora (campo vazio não apaga o antigo).
export function mergeMemory(previous = {}, learned = {}) {
  const out = {};
  for (const key of MEMORY_KEYS) {
    const fresh = String(learned?.[key] ?? "").trim().slice(0, 160);
    const old = String(previous?.[key] ?? "").trim().slice(0, 160);
    if (fresh || old) out[key] = fresh || old;
  }
  return out;
}

// 15/11/2026 (Rodrigo): o David nunca chuta nome, profissão nem ramo.
// Só vale o que está no cadastro do Master (nome editado no Master, ramo do cliente do Nexus)
// ou o que a própria pessoa disse SOBRE ELA MESMA na conversa. Na dúvida, cumprimenta sem nome e sem ramo.
export const NAME_AND_NICHE_RULES = [
  "NOME E RAMO (regra fixa do Rodrigo):",
  "- Só chame a pessoa pelo nome se estiver em 'Nome confirmado'. Se estiver 'nenhum', cumprimente SEM nome (ex.: 'Oi! Tudo bem?').",
  "- O nome do perfil do WhatsApp NÃO é o nome da pessoa. Nome de outra pessoa que apareça na conversa também não.",
  "- Nunca suponha o ramo, a profissão ou o negócio. Os clientes são de vários ramos (comida, ração, construção, depilação, despachante, streaming e outros). Só fale do ramo se estiver em 'Ramo confirmado'.",
  "- Se o ramo for 'nenhum', não cite ramo nenhum (nada de consultório, loja, restaurante, salão...). Pergunte de forma aberta, como 'Como posso te ajudar hoje?'.",
  "- 'memory': só preencha 'nome' e 'negocio' quando a pessoa falou de si mesma ('meu nome é', 'sou dono de', 'tenho uma'). Palavra solta, nome de terceiro ou profissão de outra pessoa não conta."
].join("\n");

const norm = value => String(value || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
// A pessoa falou de si mesma? Padrões conservadores: na dúvida, não vale.
const SELF_NAME = /\b(meu nome|me chamo|pode me chamar|sou o|sou a|aqui e o|aqui e a|nome:)/;
const SELF_BIZ = /\b(sou|tenho|trabalho|atuo|vendo|minha|meu|nossa|nosso|aqui na|aqui no)\b/;

// O valor guardado vale se aparece, numa mesma mensagem da pessoa, junto de uma frase sobre ela mesma.
export function declaredByPerson(field, value, inboundTexts = []) {
  const wanted = norm(value);
  if (!wanted) return false;
  const pattern = field === "nome" ? SELF_NAME : SELF_BIZ;
  return inboundTexts.some(text => {
    const body = norm(text);
    return body.includes(wanted) && pattern.test(body);
  });
}

// Tira da memória o que a pessoa não disse de si mesma (nome e negócio).
export function trustedMemory(memory = {}, inboundTexts = []) {
  const out = { ...(memory || {}) };
  for (const field of ["nome", "negocio"]) {
    if (out[field] && !declaredByPerson(field, out[field], inboundTexts)) delete out[field];
  }
  return out;
}

const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    classification: { type: "STRING", enum: [...CLASSIFICATIONS] },
    priority: { type: "INTEGER" },
    needsHuman: { type: "BOOLEAN" },
    messages: { type: "ARRAY", items: { type: "STRING" } },
    reason: { type: "STRING" },
    understood: { type: "STRING" },
    memory: {
      type: "OBJECT",
      properties: Object.fromEntries(MEMORY_KEYS.map(key => [key, { type: "STRING" }]))
    }
  },
  required: ["classification", "priority", "needsHuman", "messages", "reason"]
};

function mediaLabel(type) {
  return type === "audio" ? "um ÁUDIO (ouça o arquivo anexo)" : "uma IMAGEM (veja o arquivo anexo)";
}

export function buildAliceRequest({ knowledge, knownCustomer = "", memory, history, inboundText, mediaType, media, displayName, alreadyIntroduced, confirmedName = "", confirmedNiche = "" }) {
  const rules = [
    knowledge,
    "",
    ...(knownCustomer ? [knownCustomer, ""] : []),
    "COMO RESPONDER:",
    alreadyIntroduced
      ? "- Você já se apresentou nesta conversa; não se apresente de novo."
      : "- Esta é a primeira resposta da conversa: apresente-se como o David, assistente virtual da Flow Arts.",
    "- 'messages' tem de 1 a 3 mensagens curtas (cada uma com 1 a 3 linhas), como uma pessoa digitando no WhatsApp. Só 1 pergunta no total.",
    "- Use SOMENTE as informações acima. Nunca invente preço, prazo, desconto, resultado ou cliente.",
    "- 'understood': se chegou ÁUDIO, escreva o que a pessoa falou (transcrição fiel, curta); se chegou IMAGEM, descreva em 1 frase o que ela mostra. Para texto, deixe vazio.",
    "- 'memory': só o que a PESSOA disse ou mostrou nesta conversa (nome, negócio, cidade, se vende para empresas ou pessoa física, interesse, observação). Não invente; deixe vazio o que não sabe.",
    "- classification: urgente, lead, cliente, fornecedor, pessoal ou ruido. priority de 0 a 100.",
    "- needsHuman=true nos casos de passar para o responsável.",
    "",
    NAME_AND_NICHE_RULES
  ].join("\n");

  const memoryLines = Object.entries(memory || {}).filter(([, v]) => String(v || "").trim());
  const context = [
    `Nome confirmado: ${confirmedName || "nenhum (cumprimente sem nome)"}`,
    `Ramo confirmado: ${confirmedNiche || "nenhum (não cite ramo nenhum)"}`,
    `Nome no perfil do WhatsApp (só referência, NÃO é o nome da pessoa): ${displayName || "(vazio)"}`,
    "O que você já sabe desta pessoa:",
    memoryLines.length ? memoryLines.map(([k, v]) => `- ${k}: ${v}`).join("\n") : "(nada ainda)",
    "Histórico (mais antigo primeiro):",
    history || "(sem histórico anterior)",
    "",
    mediaType
      ? `A pessoa acabou de mandar ${mediaLabel(mediaType)}${inboundText ? ` com a legenda: ${inboundText}` : ""}.`
      : `Nova mensagem do cliente: ${inboundText}`
  ].join("\n");

  const parts = [{ text: context }];
  if (media?.data) parts.push({ inline_data: { mime_type: media.mimeType, data: media.data } });

  return {
    systemInstruction: { parts: [{ text: rules }] },
    contents: [{ role: "user", parts }],
    generationConfig: {
      temperature: 0.7,
      maxOutputTokens: 1024,
      responseMimeType: "application/json",
      responseSchema: RESPONSE_SCHEMA,
      thinkingConfig: { thinkingBudget: 0 }
    }
  };
}

export function parseAliceAnswer(data) {
  const text = (data?.candidates?.[0]?.content?.parts || []).map(p => String(p?.text || "")).join("").trim();
  return parseAliceText(text, "gemini");
}

// Lê a resposta em JSON (do Gemini ou da fila de IAs grátis).
export function parseAliceText(text, engine = "gemini") {
  const clean = String(text || "").trim();
  const start = clean.indexOf("{"), end = clean.lastIndexOf("}");
  const raw = start >= 0 && end > start ? clean.slice(start, end + 1) : clean;
  let parsed;
  try { parsed = JSON.parse(raw); } catch { return null; }
  if (!parsed || typeof parsed !== "object") return null;
  const messages = (Array.isArray(parsed.messages) ? parsed.messages : [])
    .map(m => String(m || "").trim())
    .filter(Boolean)
    .slice(0, 3)
    .map(m => m.slice(0, 700));
  if (!messages.length) return null;
  return {
    classification: CLASSIFICATIONS.has(String(parsed.classification)) ? String(parsed.classification) : "cliente",
    priority: Math.max(0, Math.min(100, Number(parsed.priority ?? 50) || 0)),
    needsHuman: parsed.needsHuman === true,
    messages,
    reply: messages.join("\n\n"),
    reason: String(parsed.reason || "").slice(0, 300),
    understood: String(parsed.understood || "").trim().slice(0, 1500),
    memory: mergeMemory({}, parsed.memory || {}),
    fallback: false,
    engine
  };
}

// Reserva da Alice: se o Gemini falhar ou der limite, responde pela fila de IAs grátis
// (Groq, OpenRouter, Mistral, NVIDIA, Cloudflare). Essa reserva só lê texto: se chegou
// áudio ou imagem, ela pede com gentileza para a pessoa escrever.
export function freeAliceMessages(request) {
  const rules = String(request?.systemInstruction?.parts?.[0]?.text || "");
  const parts = request?.contents?.[0]?.parts || [];
  const context = parts.map(p => String(p?.text || "")).filter(Boolean).join("\n");
  const hasMedia = parts.some(p => p?.inline_data);
  const system = [
    rules,
    hasMedia ? "- Agora você NÃO consegue ouvir o áudio nem ver a imagem. Peça com gentileza para a pessoa escrever a mensagem. Deixe 'understood' vazio." : "",
    'Responda SOMENTE com JSON válido, sem texto fora dele, no formato: {"classification":"lead","priority":70,"needsHuman":false,"messages":["..."],"reason":"...","understood":"","memory":{}}'
  ].filter(Boolean).join("\n");
  return { system, user: context };
}

function openAIText(data) {
  if (typeof data?.output_text === "string") return data.output_text;
  for (const item of Array.isArray(data?.output) ? data.output : []) {
    for (const part of Array.isArray(item?.content) ? item.content : []) {
      if (typeof part?.text === "string") return part.text;
    }
  }
  return "";
}

// David (15/11/2026, pedido do Rodrigo): texto vai pela OpenAI, com a chave do painel Master
// (a única que usa essa chave). Áudio e imagem seguem pelo Gemini, como antes. Se a OpenAI
// falhar (sem chave, sem saldo, limite do dia), cai na reserva de sempre: Gemini e IAs grátis.
export async function davidReply(env, clientId, request, fetcher = fetch, deps = {}) {
  const parts = request?.contents?.[0]?.parts || [];
  const hasMedia = parts.some(p => p?.inline_data);
  if (!hasMedia) {
    try {
      const respond = deps.davidResponses || (await import("./openai.js")).davidResponses;
      const { system, user } = freeAliceMessages(request);
      const data = await respond(env, clientId, {
        input: [{ role: "system", content: system }, { role: "user", content: user }],
        max_output_tokens: 900,
        // 17/12/2026: a OpenAI esperava até 20 s; com a reserva e o "digitando…" passava do limite do webhook.
        nexusTimeoutMs: 15000
      });
      const answer = parseAliceText(openAIText(data), "openai");
      if (answer) return answer;
    } catch {
      // segue para a reserva
    }
  }
  return aliceReply(env, request, fetcher, deps);
}

export async function aliceReply(env, request, fetcher = fetch, deps = {}) {
  try {
    return await geminiAliceReply(env, request, fetcher);
  } catch (geminiError) {
    const chat = deps.freeChat || freeChat;
    let out;
    try {
      out = await chat(env, { ...freeAliceMessages(request), maxTokens: 900, temperature: 0.6, timeoutMs: 20000 },
        { fetcher, order: providerOrder(env).filter(name => name !== "gemini") });
    } catch {
      throw geminiError;
    }
    const answer = parseAliceText(out?.text, out?.provider || "free");
    if (!answer) throw geminiError;
    return answer;
  }
}

async function geminiAliceReply(env, request, fetcher) {
  const key = String(env?.GEMINI_API_KEY || "").trim();
  if (!key) throw new Error("gemini_key_missing");
  const model = String(env?.WHATSAPP_GEMINI_MODEL || DEFAULT_MODEL).trim();
  const res = await fetcher(API + encodeURIComponent(model) + ":generateContent", {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify(request),
    signal: AbortSignal.timeout(20000)
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error("gemini_http_" + res.status + ":" + String(data?.error?.status || "").slice(0, 40));
  const answer = parseAliceAnswer(data);
  if (!answer) throw new Error("gemini_bad_answer");
  return answer;
}

// "Digitando…" no WhatsApp do cliente (também marca a mensagem como lida). Some sozinho
// quando a resposta chega ou depois de ~25 s. Falhar aqui nunca impede a resposta.
export async function showTyping(env, messageId, fetcher = fetch) {
  const base = graphBase(env);
  const phoneNumberId = String(env?.WHATSAPP_PHONE_NUMBER_ID || "").trim();
  const token = String(env?.WHATSAPP_ACCESS_TOKEN || "").trim();
  if (!base || !phoneNumberId || !token || !messageId) return false;
  try {
    const res = await fetcher(base + encodeURIComponent(phoneNumberId) + "/messages", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        status: "read",
        message_id: String(messageId),
        typing_indicator: { type: "text" }
      }),
      signal: AbortSignal.timeout(8000)
    });
    return res.ok;
  } catch {
    return false;
  }
}

// Tempo de "digitação" de cada mensagem: parece gente, mas sem deixar o cliente esperando muito.
export function typingDelayMs(text, env) {
  if (String(env?.WHATSAPP_HUMAN_DELAY || "").trim().toLowerCase() === "off") return 0;
  return Math.min(3000, 800 + String(text || "").length * 25);
}

export function sleep(ms, env) {
  if (!ms) return Promise.resolve();
  if (typeof env?.__sleep === "function") return env.__sleep(ms);
  return new Promise(resolve => setTimeout(resolve, ms));
}
