// Painel do cliente: enviar conteúdo PRONTO (feed, carrossel, reels ou stories) — pedido do Rodrigo em 16/10.
// Quem envia é o próprio cliente: o post já nasce aprovado, no dia e hora que ele escolheu.
// Nada de IA aqui (sem custo na OpenAI). Dá para trocar o dia ou cancelar antes de publicar.

import { BLOCKED_PUBLISH_CLIENTS } from "./publisher.js";
import { brandProfileVersion } from "./client-brand.js";
import { brandClientId } from "./clients.js";
import { brasiliaToIso } from "./manual-reel.js";
import { toInstagramJpeg } from "./manual-carousel.js";
import { VISUAL_REVIEW_POLICY } from "./visual-review.js";
import { loadFrames, hasFrames, pickFrame, composeFramed, imageHasText, imageTextAnswer, TEXT_ART_CLIENTS_RE, TEXT_CHECK_VERSION, NEXUS_WRITES_TEXT_ON_ARRIVAL, stampLogo, logoPositionFor, hasPanel, pickPanel, composePanel, panelThemeFor, nextPanelCounter, visionText } from "./art-frame.js";
import { packshotOnUpload, packshotCaption, readArtProduct, productCaption } from "./packshot.js";
import { PHOTO_CAMPAIGNS } from "./client-photo-plans.js";
import { withOrderCode, isReadyCaption } from "./caption-templates.js";
import { ART_MESSAGES, artShape, assertArtFits, assertVideoFits, keepArt, readImageSize } from "./art-format.js";

export const UPLOAD_TYPES = Object.freeze(["feed", "carousel", "reel", "story"]);
// Clientes cujas artes do Gemini JÁ CHEGAM com texto (Rodrigo, 02/12/2026): mesmo marcadas como "foto limpa",
// o Nexus pergunta à IA se tem texto; na dúvida (IA fora), trata como arte com texto: só a logo, sem moldura e sem embalagem.
export const TEXT_FIRST_CLIENTS = Object.freeze(new Set(["adimax-eduardo-soares"]));

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const VIDEO_TYPES = new Set(["video/mp4", "video/quicktime"]);
const IMAGE_MAX_BYTES = 8 * 1024 * 1024;
const VIDEO_MAX_BYTES = 95 * 1024 * 1024;

function isMp4(bytes) {
  return bytes.length >= 12 && String.fromCharCode(...bytes.slice(4, 8)) === "ftyp";
}

function files(form, name) {
  return form.getAll(name).filter(file => file && typeof file.arrayBuffer === "function");
}

function checkImage(file) {
  if (!IMAGE_TYPES.has(String(file.type || "").toLowerCase())) throw new Error("image_type");
  if (!file.size || file.size > IMAGE_MAX_BYTES) throw new Error("image_size");
}

async function checkVideo(file) {
  if (!VIDEO_TYPES.has(String(file.type || "").toLowerCase())) throw new Error("video_type");
  if (!file.size || file.size > VIDEO_MAX_BYTES) throw new Error("video_size");
  if (!isMp4(new Uint8Array(await file.slice(0, 16).arrayBuffer()))) throw new Error("video_type");
}

async function logoKeyOf(env, client) {
  try {
    const { effectiveBrand } = await import("./client-identity.js");
    return String((await effectiveBrand(env, client))?.logoKey || "");
  } catch {
    return "";
  }
}

// options (Master, 18/10): approval "pending" = o cliente aprova no painel; allowClientDate = sem data, o cliente escolhe.
export async function createClientUpload(env, client, form, now = new Date(), options = {}) {
  if (!env.MEDIA) throw new Error("r2_unavailable");
  const origin = String(env.PUBLIC_BASE_URL || "").replace(/\/+$/, "");
  if (!origin) throw new Error("public_base_url_missing");
  const clientId = String(client?.id || "");
  if (!clientId || BLOCKED_PUBLISH_CLIENTS.has(clientId)) throw new Error("client_invalid");

  const type = String(form.get("type") || "").trim();
  if (!UPLOAD_TYPES.includes(type)) throw new Error("type_invalid");
  let caption = type === "story" ? "" : String(form.get("caption") || "").trim().slice(0, 2200);
  if (type !== "story" && !caption) throw new Error("caption_required");
  const clientPicksDate = options.allowClientDate === true && String(form.get("when") || "") === "client";
  const time = clientPicksDate ? "" : String(form.get("time") || "");
  const scheduledFor = clientPicksDate ? null : brasiliaToIso(form.get("date"), time);
  if (!clientPicksDate && !scheduledFor) throw new Error("schedule_invalid");
  if (!clientPicksDate && new Date(scheduledFor).getTime() < now.getTime() + 10 * 60 * 1000) throw new Error("schedule_too_soon");

  const id = "upload-" + type + "-" + crypto.randomUUID();
  const base = "posts/" + clientId + "/" + id + "/";
  const meta = { clientId, postId: id, kind: "client-upload-" + type };
  // REGRA FIXA (Rodrigo, 29/10 e 05/11/2026): imagem que chega SEM texto ganha logo, título, vantagens e botão
  // escritos pelo Nexus POR CIMA da foto inteira. Imagem que já tem texto vai como veio. "jaTemTexto=1" pula a checagem.
  const alreadyText = options.skipFrame === true || String(form.get("jaTemTexto") || "") === "1";
  const frames = alreadyText ? null : await loadFrames(env).catch(() => null);
  const frameClientId = brandClientId(client);
  const canFrame = NEXUS_WRITES_TEXT_ON_ARRIVAL && Boolean(frames && hasFrames(frames, frameClientId));
  // Moldura de painel (Rodrigo, 20/11/2026): foto sem texto ganha o painel do cliente, textos e logo dele.
  const canPanel = Boolean(frames && hasPanel(frames, frameClientId));
  // Foto limpa garantida (Gemini pelo botão "Enviar ao Nexus"): não pergunta à IA se tem texto.
  const cleanPhoto = String(form.get("fotoLimpa") || "") === "1";
  const textFirst = TEXT_FIRST_CLIENTS.has(String(frameClientId || clientId));
  // Arte com texto de cliente com catálogo (Adimax, Quatree): a legenda fala do produto escrito na arte.
  const marcaCatalogo = PHOTO_CAMPAIGNS[frameClientId]?.packshot === true ? String(PHOTO_CAMPAIGNS[frameClientId].marca || "") : "";
  let artHasText = alreadyText;
  // 01/01/2027: legenda escrita por quem enviou fica como veio. O Nexus só troca a automática (a pronta do nicho ou a da IA);
  // antes ele lia o produto na arte e trocava até a escrita à mão, às vezes pela ração errada.
  const ownCaption = Boolean(caption) && options.createdBy !== "agente-ia"
    && String(form.get("legendaAutomatica") || "") !== "1" && !isReadyCaption(client, caption);
  let productRead = null;
  const readProduct = async bytes => {
    if (!marcaCatalogo || productRead || ownCaption) return;
    productRead = await readArtProduct(env, { marca: marcaCatalogo, bytes, askVision: (b, q) => visionText(env, b, q, { maxTokens: 60, width: 1024 }) })
      .catch(() => ({ lido: "", produto: null }));
    textReport.push("produto:" + String(productRead.produto?.nome || (productRead.lido ? "nao-achado" : "nao-lido")).slice(0, 60));
  };
  // Logo do Master em toda arte que chega, com ou sem texto (Rodrigo, 18/11/2026). Sem logo no Master, vai como veio.
  const logoKey = options.skipLogo === true ? "" : await logoKeyOf(env, client);
  const textReport = [];
  let packProduct = null;
  let frameSeed = Math.floor(now.getTime() / 3600000);
  const putImage = async (file, name, size, numero = null) => {
    const key = base + name;
    let body = null;
    if (canPanel) {
      let bytes = new Uint8Array(await file.arrayBuffer());
      // null = a IA grátis não respondeu. Foto pura (todos menos GILTEC e Quatree) segue para a moldura.
      let hasText = cleanPhoto && !textFirst ? false : await imageTextAnswer(env, bytes);
      if (hasText === null) {
        textReport.push("ia-indisponivel");
        hasText = textFirst || TEXT_ART_CLIENTS_RE.test(String(frameClientId || clientId));
      }
      if (hasText) {
        textReport.push("ja-tinha-texto");
        artHasText = true;
      } else {
        const story = size.height > 1500;
        try {
          // 02/12/2026: Quatree/Adimax — foto limpa do Gemini ganha a embalagem REAL do catálogo antes da moldura.
          const marca = cleanPhoto && !textFirst && PHOTO_CAMPAIGNS[frameClientId]?.packshot === true ? PHOTO_CAMPAIGNS[frameClientId].marca : "";
          if (marca) {
            try {
              const pack = await packshotOnUpload(env, { marca, clientId: frameClientId, bytes, story, askVision: (b, q) => visionText(env, b, q) });
              if (pack) { bytes = pack.bytes; packProduct = packProduct || pack.produto; textReport.push("embalagem:" + String(pack.produto.nome || "").slice(0, 60)); }
            } catch (erro) {
              console.error("upload_packshot_failed", { clientId, error: String(erro?.message || erro) });
              textReport.push("sem-embalagem-erro");
            }
          }
          const theme = await panelThemeFor(env, frameClientId, bytes, { meta: frames });
          const frame = pickPanel(frames, frameClientId, story, theme, await nextPanelCounter(env, frameClientId, story));
          // Envio grande (27 fotos, 20/11/2026): a montagem às vezes falha por um instante. Tenta de novo 2 vezes.
          for (let tentativa = 0; ; tentativa++) {
            try { body = await composePanel(env, bytes, frame, { story, logoKey }); break; }
            catch (erro) { if (tentativa >= 2) throw erro; await new Promise(r => setTimeout(r, 1500 * (tentativa + 1))); }
          }
          textReport.push("moldura-da-cliente");
        } catch (error) {
          console.error("upload_panel_failed", { clientId, error: String(error?.message || error) });
          textReport.push("sem-moldura-erro");
        }
      }
    }
    if (!body && canFrame) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const real = readImageSize(bytes);
      if (artShape(real?.width, real?.height) === "square") {
        textReport.push("sem-texto-1x1"); // a camada de texto é 4:5 ou 9:16; quadrada fica como veio
      } else if (await imageHasText(env, bytes)) {
        textReport.push("ja-tinha-texto");
      } else {
        const story = size.height > 1500;
        const frame = pickFrame(frames, frameClientId, story, frameSeed++);
        try {
          body = await composeFramed(env, bytes, frame, { story, numero });
          textReport.push("texto-do-nexus");
        } catch (error) {
          console.error("upload_frame_failed", { clientId, error: String(error?.message || error) });
          textReport.push("sem-texto-erro");
        }
      }
    }
    if (artHasText) await readProduct(new Uint8Array(await file.arrayBuffer()));
    if (!body && logoKey) {
      try {
        body = await stampLogo(env, new Uint8Array(await file.arrayBuffer()), logoKey, { story: size.height > 1500, position: logoPositionFor(clientId) });
        textReport.push("logo-do-master");
      } catch (error) {
        const why = String(error?.message || error);
        console.error("upload_logo_failed", { clientId, error: why });
        textReport.push(why === "no_free_corner" ? "sem-logo-canto-ocupado" : "sem-logo-erro");
      }
    }
    await env.MEDIA.put(key, body || await keepArt(env, file), {
      httpMetadata: { contentType: "image/jpeg", cacheControl: "public, max-age=31536000, immutable" }, customMetadata: meta
    });
    return origin + "/media/" + key;
  };
  const putVideo = async file => {
    const key = base + "video.mp4";
    await env.MEDIA.put(key, file.stream(), {
      httpMetadata: { contentType: "video/mp4", cacheControl: "public, max-age=31536000, immutable" }, customMetadata: meta
    });
    return origin + "/media/" + key;
  };

  const toVerticalCover = async cover => {
    const key = base + "capa.jpg";
    await env.MEDIA.put(key, await toInstagramJpeg(env, cover, { width: 1080, height: 1920 }), {
      httpMetadata: { contentType: "image/jpeg", cacheControl: "public, max-age=31536000, immutable" }, customMetadata: meta
    });
    return origin + "/media/" + key;
  };

  const FEED = { width: 1080, height: 1350 };
  const VERTICAL = { width: 1080, height: 1920 };
  let imageUrl = "";
  let formatBuild = {};
  if (type === "feed") {
    const [image] = files(form, "images");
    if (!image) throw new Error("image_required");
    checkImage(image);
    await assertArtFits(env, "feed", [image]);
    imageUrl = await putImage(image, "imagem.jpg", FEED);
    formatBuild = { status: "approved", kind: "post", imageUrl };
  } else if (type === "carousel") {
    const images = files(form, "images");
    if (images.length < 2 || images.length > 10) throw new Error("images_count");
    images.forEach(checkImage);
    await assertArtFits(env, "carousel", images);
    const urls = [];
    for (let i = 0; i < images.length; i++) urls.push(await putImage(images[i], "cartao-" + (i + 1) + ".jpg", FEED, i < 5 ? i + 1 : null));
    imageUrl = urls[0];
    formatBuild = { status: "approved", kind: "carousel", carouselUrls: urls, cardCount: urls.length };
  } else {
    const [video] = files(form, "video");
    const [image] = files(form, "images");
    const [cover] = files(form, "cover");
    if (type === "reel" && !video) throw new Error("video_required");
    if (type === "story" && !video && !image) throw new Error("story_media_required");
    if (video) {
      await checkVideo(video);
      await assertVideoFits(video);
      if (!cover) throw new Error("cover_required");
      checkImage(cover);
      const videoUrl = await putVideo(video);
      imageUrl = await toVerticalCover(cover);
      formatBuild = { status: "approved", kind: type, videoUrl, imageUrl };
    } else {
      checkImage(image);
      await assertArtFits(env, "story", [image]);
      imageUrl = await putImage(image, "story.jpg", VERTICAL);
      formatBuild = { status: "approved", kind: "story", imageUrl };
    }
  }

  // 02/12/2026: com embalagem colada, a legenda passa a dizer o nome exato do produto (diretriz de venda da Quatree).
  // A estação (Natal até 25/12, Ano Novo de 26 a 31/12) é a do dia em que o post SAI, não a do envio.
  const captionDay = scheduledFor ? new Date(scheduledFor) : now;
  if (packProduct && type !== "story" && !ownCaption) caption = withOrderCode(client, packshotCaption(packProduct, captionDay)) || caption;
  // Arte que já chegou com texto: legenda do produto escrito nela (nunca de outro); sem produto lido, legenda da marca.
  else if (productRead && type !== "story" && !ownCaption) caption = withOrderCode(client, productCaption(marcaCatalogo, productRead.produto, captionDay)) || caption;
  const requestedFormat = type === "feed" ? "post" : type;
  const title = (caption.split("\n").map(line => line.trim()).find(Boolean) || ({ story: "Story", reel: "Reel", feed: "Post", carousel: "Carrossel" })[type]).slice(0, 160);
  const payload = {
    clientName: client.name || clientId,
    instagram: client.instagram || "",
    imageUrl,
    title,
    creativeFeatures: { requestedFormat, hook: title },
    formatBuild: { ...formatBuild, source: "client-upload", builtAt: new Date().toISOString(), ...(textReport.length ? { artText: textReport, artChecked: true, artCheckVersion: TEXT_CHECK_VERSION } : {}), ...(alreadyText ? { artChecked: true, artCheckVersion: TEXT_CHECK_VERSION } : {}) },
    qualityGates: { copyChief: "approved", designer: "approved", formatBuilder: "approved" },
    visualReview: { version: VISUAL_REVIEW_POLICY.version, media: imageUrl, status: "approved", qualityScore: 100, reviewer: options.reviewer || "client", reason: options.reason || "Conteúdo enviado pronto pelo cliente" },
    intelligence: { format: requestedFormat, plannedFormat: requestedFormat, mediaSource: options.mediaSource || "client-upload" },
    dateChoice: "client",
    source: options.source || "portal:client-upload",
    manual: true,
    retryCount: 0,
    brandProfileVersion: brandProfileVersion(clientId),
    createdBy: options.createdBy || "client"
  };
  const approval = options.approval === "pending" ? "pending" : "approved";
  await env.DB.prepare(
    "INSERT INTO post_ledger(id,client_id,scheduled_for,scheduled_hour,status,approval_status,media_id,caption,image_object_key,error,cost_usd,payload_json,created_at,updated_at) VALUES(?1,?2,?3,?4,'ready',?7,'',?5,'','',0,?6,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)"
  ).bind(id, clientId, scheduledFor, time, caption, JSON.stringify(payload), approval).run();
  return { ok: true, id, type, scheduledFor, approval, artText: textReport };
}

export const CLIENT_UPLOAD_MESSAGES = {
  ...ART_MESSAGES,
  type_invalid: "Escolha o tipo: feed, carrossel, reels ou stories.",
  caption_required: "Escreva a legenda.",
  schedule_invalid: "Escolha o dia e a hora.",
  schedule_too_soon: "Escolha um horário pelo menos 10 minutos à frente.",
  image_required: "Escolha a imagem.",
  images_count: "Escolha de 2 a 10 imagens para o carrossel.",
  image_type: "As imagens precisam ser JPG, PNG ou WEBP.",
  image_size: "Cada imagem pode ter no máximo 8 MB.",
  image_convert_unavailable: "Envie a imagem em JPG.",
  image_convert_failed: "Não consegui preparar a imagem. Tente em JPG.",
  video_required: "Escolha o vídeo do Reels.",
  story_media_required: "Escolha uma imagem ou um vídeo para o Stories.",
  video_type: "O vídeo precisa ser MP4 (ou MOV).",
  video_size: "O vídeo passa de 95 MB. Exporte em 720p ou 1080p.",
  cover_required: "Não consegui tirar a capa do vídeo. Tente outro navegador.",
  client_invalid: "Esta conta não pode publicar.",
  r2_unavailable: "O armazenamento está fora do ar. Tente mais tarde.",
  public_base_url_missing: "Falta configurar o endereço público do servidor."
};
