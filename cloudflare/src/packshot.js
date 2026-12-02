// Embalagem real por cima do cenário da IA (pedido do Rodrigo, 27/11/2026).
// A IA nunca desenha embalagem (inventa letra, marca e saco). Ela faz só o cenário com um espaço vazio,
// e o Nexus cola a foto REAL da embalagem tirada do catálogo 2026 (public/catalogo/catalogo.json).
// Adimax: a linha Qualidy nunca entra (o Eduardo não vende). Quatree Supreme: do site oficial (url).

let cached = null;

export async function loadCatalog(env) {
  if (cached) return cached;
  if (!env?.ASSETS?.fetch) return null;
  const res = await env.ASSETS.fetch(new Request("https://assets.local/catalogo/catalogo.json")).catch(() => null);
  if (!res?.ok) return null;
  cached = await res.json().catch(() => null);
  return cached;
}

export function resetCatalogCache() { cached = null; }

const QUALIDY = /qualid[iy]/i;

// Produto do dia: gira pela lista, cada peça do dia com um produto diferente.
export function pickProduct(catalog, marca, d, i) {
  const list = (catalog?.[marca] || []).filter(p => (p?.arquivo || p?.url) && !QUALIDY.test(String(p.nome || "")));
  if (!list.length) return null;
  const n = list.length;
  // Passo 7 (número primo) espalha as linhas para não repetir a mesma família em seguida.
  return list[(((d * 4 + i) * 7) % n + n) % n];
}

// Onde a embalagem entra (combina com a moldura nova: título do post no alto à direita, botão no centro
// embaixo; texto do story na parte de baixo).
export function productPlace(story, item) {
  const W = 1080, H = story ? 1920 : 1350;
  // 27/11/2026 (prévia real): no story a IA pôs o cão no meio e a embalagem o cobriu. Agora a embalagem é
  // menor e fica no canto de baixo à direita (acima do texto); o pet fica à esquerda. No post, mais à direita.
  const maxH = story ? 520 : 560;
  // Foto do catálogo pequena (Adimax): não aumenta mais que 2x, para não ficar borrada.
  const nativeH = Number(item?.altura) || maxH;
  const h = Math.min(maxH, Math.round(nativeH * 2));
  const w = Math.round(h * (Number(item?.largura) || 1) / (Number(item?.altura) || 1));
  if (story) return { w, h, left: W - w - 50, top: 1240 - h };
  // Post: lado direito, entre o título (até ~420) e o botão (~1120).
  return { w, h, left: W - w - 40, top: 1105 - h };
}

export async function composeProduct(env, sceneBytes, item, aspect) {
  if (!env?.IMAGES || (!item?.url && !env?.ASSETS?.fetch)) throw new Error("packshot_unavailable");
  const story = aspect === "9:16";
  // Supreme (27/11/2026): a embalagem vem do site oficial da Quatree (já recortada pelo CDN do site).
  const res = item.url
    ? await fetch(String(item.url), { cf: { cacheTtl: 604800, cacheEverything: true } })
    : await env.ASSETS.fetch(new Request("https://assets.local/" + String(item.arquivo)));
  if (!res.ok) throw new Error("packshot_missing");
  const pack = new Uint8Array(await res.arrayBuffer());
  const place = productPlace(story, item);
  const stream = b => new Blob([b]).stream();
  const canvas = env.IMAGES.input(stream(sceneBytes)).transform({ width: 1080, height: story ? 1920 : 1350, fit: "cover" })
    .draw(env.IMAGES.input(stream(pack)).transform({ width: place.w, height: place.h, fit: "scale-down" }), { left: place.left, top: place.top });
  const out = await (await canvas.output({ format: "image/jpeg", quality: 92 })).response();
  if (!out.ok) throw new Error("packshot_compose_http_" + out.status);
  return new Uint8Array(await out.arrayBuffer());
}

// Fotos do Gemini pelo navegador (Rodrigo, 02/12/2026): a foto chega pela Biblioteca (fotoLimpa=1) sem embalagem.
// Para Quatree e Adimax o Nexus cola a embalagem REAL do catálogo, do mesmo bicho da foto (cão ou gato).
// A IA grátis só responde "tem gato?"; na dúvida, cão. O contador gira os produtos de cada bicho.
export function pickProductBySpecies(catalog, marca, especie, n) {
  const all = (catalog?.[marca] || []).filter(p => (p?.arquivo || p?.url) && !QUALIDY.test(String(p.nome || "")));
  const list = all.filter(p => p.especie === especie);
  const pool = list.length ? list : all;
  if (!pool.length) return null;
  const k = pool.length;
  return pool[(((Number(n) || 0) * 7) % k + k) % k];
}

async function nextPackshotCounter(env, clientId, especie) {
  const key = "packshot-estado/" + String(clientId) + ".json";
  let state = {};
  try { const obj = await env.MEDIA.get(key); if (obj) state = await obj.json(); } catch { /* começa do zero */ }
  const n = Number(state[especie]) || 0;
  state[especie] = n + 1;
  await env.MEDIA.put(key, JSON.stringify(state), { httpMetadata: { contentType: "application/json" } }).catch(() => {});
  return n;
}

export function parseIsCat(answer) {
  const t = String(answer || "").trim().toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  return /^(SIM|YES)\b/.test(t);
}

// Devolve { bytes, produto } ou null (cliente sem catálogo, ou sem foto de embalagem).
export async function packshotOnUpload(env, { marca, clientId, bytes, story, askVision }) {
  if (!marca) return null;
  const catalog = await loadCatalog(env);
  if (!catalog?.[marca]?.length) return null;
  const answer = askVision ? await askVision(bytes, "Is there a CAT (not a dog) in this photo? Answer only YES or NO.").catch(() => null) : null;
  const especie = parseIsCat(answer) ? "gato" : "cao";
  const produto = pickProductBySpecies(catalog, marca, especie, await nextPackshotCounter(env, clientId, especie));
  if (!produto) return null;
  return { bytes: await composeProduct(env, bytes, produto, story ? "9:16" : "4:5"), produto };
}

// Legenda de venda da embalagem colada (02/12/2026, pedido do Rodrigo): diz o nome EXATO do produto do catálogo,
// segue o modelo de QUATREE_DIRETRIZ_VENDAS.md e, em dezembro, puxa o Natal. Nada de preço, benefício ou promessa.
const LINHAS = ["Supreme", "Life", "Select", "Gourmet", "Premium", "Hotdog", "Hotcat", "Carne"];
export function packshotCaption(produto = {}, now = new Date()) {
  const nome = String(produto.nome || "").trim();
  if (!nome) return "";
  const linha = LINHAS.find(l => new RegExp("\\b" + l + "\\b", "i").test(nome)) || "";
  const pet = produto.especie === "gato" ? "gato" : "cão";
  const natal = now.getUTCMonth() === 11;
  const tag = linha ? " #Quatree" + linha : "";
  return [
    (natal ? "🎄 " : "") + nome + ".",
    "",
    natal
      ? `Natal chegando: tem cliente com ${pet} na sua loja? Deixe a ${nome.replace(/^Quatree\s+/i, "Quatree ")} na prateleira para as compras de fim de ano.`
      : `Tem cliente com ${pet} na sua loja? Coloque essa linha Quatree na prateleira.`,
    "Faça o pedido com o representante Quatree da região.",
    "",
    "Comente QUERO que a gente te chama no direct 📩",
    "",
    ("#Quatree" + tag + " #PetShop #CasaDeRacao #Agropecuaria" + (natal ? " #Natal" : "")).trim()
  ].join("\n");
}

// ---------- Arte que JÁ CHEGA com texto (Adimax, Rodrigo 02/12/2026) ----------
// A arte do Gemini já traz a embalagem e o nome do produto escrito (subtítulo). O Nexus não cola embalagem nem
// moldura: só lê o nome do produto, acha no catálogo e escreve a legenda DESSE produto (nunca de outro).

// Natal até 25/12 e Ano Novo de 26 a 31/12 (horário de Brasília).
export function seasonFor(now = new Date()) {
  const br = new Date(now.getTime() - 3 * 3600000);
  if (br.getUTCMonth() !== 11) return "";
  return br.getUTCDate() <= 25 ? "natal" : "ano-novo";
}

const STOP = new Set(["de", "e", "com", "sabor", "racao", "para", "seu", "sua", "adimax", "quatree", "a", "o", "do", "da", "nova", "novo"]);
const SAME = { caes: "cao", cães: "cao", gatos: "gato", filhotes: "filhote", adultos: "adulto", castrados: "castrado", portes: "porte", senior: "senior", "senio": "senior", medios: "medio", grandes: "grande", pequenos: "pequeno" };
export function productTokens(text) {
  return new Set(String(text || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9+ ]+/g, " ").split(/\s+/)
    .map(w => SAME[w] || w)
    .filter(w => w && !STOP.has(w) && !/^\d+(g|kg)?$/.test(w)));
}

// Produto do catálogo cujo nome mais combina com o texto lido na arte. null se nenhum combina com segurança.
export function matchCatalogProduct(catalog, marca, text) {
  const read = productTokens(text);
  if (read.size < 2) return null;
  const list = (catalog?.[marca] || []).filter(p => p?.nome && !QUALIDY.test(String(p.nome)));
  let best = null, second = 0;
  for (const p of list) {
    const name = productTokens(p.nome);
    let inter = 0;
    for (const w of read) if (name.has(w)) inter++;
    const score = inter / (read.size + name.size - inter);
    if (!best || score > best.score) { second = best?.score || 0; best = { produto: p, score }; }
    else if (score > second) second = score;
  }
  if (!best || best.score < 0.34 || best.score - second < 0.04) return null;
  return best.produto;
}

export const READ_PRODUCT_PROMPT = "This is a pet food advertisement with text written on it. Copy EXACTLY the name of the pet food product "
  + "written in the text (product line plus who it is for: dog or cat, puppy/adult/senior, size). Do not copy the big title, "
  + "the button or the brand slogan. Answer only with the product name, in the original language.";

// Lê a arte e devolve { lido, produto }. produto vem do catálogo (nome exato) ou null.
export async function readArtProduct(env, { marca, bytes, askVision }) {
  if (!marca || !askVision) return { lido: "", produto: null };
  const lido = String(await askVision(bytes, READ_PRODUCT_PROMPT).catch(() => "") || "").replace(/\s+/g, " ").trim().slice(0, 160);
  if (!lido || QUALIDY.test(lido)) return { lido, produto: null };
  const catalog = await loadCatalog(env);
  const produto = matchCatalogProduct(catalog, marca, lido);
  if (produto) return { lido, produto };
  // Não achou um só produto no catálogo (ex.: o nome lido serve para cão e gato), mas o texto é de uma linha da marca:
  // a legenda usa o nome como está escrito na arte. Nunca troca por outro produto.
  const linhas = marca === "adimax" ? /f[oó]rmula natural|origens|magnus/i : /quatree/i;
  return { lido, produto: linhas.test(lido) && lido.length <= 90 ? { nome: lido, especie: /\bgat/i.test(lido) ? "gato" : /\bc[aã](o|es)\b/i.test(lido) ? "cao" : "", lido: true } : null };
}

// Nome bonito para a legenda: sem gramatura, sem pedaço cortado do catálogo, maiúsculas só no começo das palavras.
export function displayName(nome) {
  let t = String(nome || "").replace(/\s\d+[,.]?\d*\s?(G|KG)\b/gi, "").replace(/\sDE\s[\d,]+.*$/i, "").replace(/\s20\s/g, " ").replace(/\s+/g, " ").trim();
  if (String(nome || "").length >= 85) t = t.replace(/,\s*[^,]*$/, "").trim();
  return t.split(" ").map(w => (w.length > 2 && w === w.toUpperCase() && /[A-ZÀ-Ú]/.test(w)) ? w[0] + w.slice(1).toLowerCase() : w).join(" ");
}

const ADIMAX_LINES = [["Fórmula Natural", "FormulaNatural"], ["Origens", "Origens"], ["Magnus", "Magnus"]];
// Público do Eduardo (Rodrigo, 02/12/2026): ele é REPRESENTANTE da Adimax e vende para quem revende — pet shop,
// casa de ração, agropecuária. A legenda fala com o LOJISTA (prateleira, pedido, região), nunca com o tutor.
// Sem preço, sem benefício inventado, sem "mais vendido". CTA: WhatsApp no link do perfil.
export const ADIMAX_CTA = "Chame o Eduardo no WhatsApp: link no perfil 📲";
export function adimaxCaption(produto = {}, now = new Date()) {
  const nome = displayName(produto.nome);
  if (!nome) return "";
  const gato = produto.especie === "gato" || /\bgat/i.test(nome);
  const curto = nome.replace(/\s+(Sabor|Portes?)\b.*$/i, "").trim() || nome;
  const linha = ADIMAX_LINES.find(([l]) => nome.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").includes(l.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")));
  const season = seasonFor(now);
  const ano = new Date(now.getTime() - 3 * 3600000).getUTCFullYear() + 1;
  const tutor = gato ? "quem tem gato" : produto.especie === "cao" ? "quem tem cachorro" : "o tutor";
  const abertura = season === "natal"
    ? `Natal chegando e ${tutor} vai passar na sua loja. Tem ${curto} na prateleira?`
    : season === "ano-novo"
      ? `Comece ${ano} com a prateleira abastecida: ${curto} para ${tutor} da sua região.`
      : `Sua loja tem ${curto} para ${tutor}?`;
  const tags = ["#Adimax", linha ? "#" + linha[1] : "", "#PetShop", "#CasaDeRação", "#RevendaAdimax", season === "natal" ? "#Natal" : season === "ano-novo" ? "#AnoNovo" : ""].filter(Boolean);
  return [
    (season === "natal" ? "🎄 " : season === "ano-novo" ? "🥂 " : "") + nome,
    "",
    abertura,
    "Faça o pedido com o Eduardo, representante Adimax na sua região.",
    "",
    ADIMAX_CTA,
    "",
    tags.join(" ")
  ].join("\n");
}

// Legenda de venda do produto, pela marca. Sem produto reconhecido: legenda da marca, sem citar produto nenhum.
export function productCaption(marca, produto, now = new Date()) {
  if (marca === "adimax") {
    if (produto?.nome) return adimaxCaption(produto, now);
    const season = seasonFor(now);
    return [
      (season === "natal" ? "🎄 " : season === "ano-novo" ? "🥂 " : "") + "Adimax para a sua loja",
      "",
      season === "natal" ? "Natal chegando: abasteça a sua loja com Fórmula Natural, Origens e Magnus." : season === "ano-novo" ? "Comece o ano com a prateleira abastecida de Adimax." : "Fórmula Natural, Origens e Magnus para a sua loja.",
      "Faça o pedido com o Eduardo, representante Adimax na sua região.",
      "",
      ADIMAX_CTA,
      "",
      "#Adimax #PetShop #CasaDeRação #RevendaAdimax" + (season === "natal" ? " #Natal" : season === "ano-novo" ? " #AnoNovo" : "")
    ].join("\n");
  }
  return produto?.nome ? packshotCaption(produto, now) : "";
}
