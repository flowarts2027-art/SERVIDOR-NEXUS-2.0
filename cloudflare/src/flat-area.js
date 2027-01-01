// Canto vazio sem perguntar à IA (01/01/2027). A IA grátis dizia "ocupado" em canto liso e o post saía sem logo.
// Aqui o recorte vira PNG pequeno, é lido ponto a ponto e conta as bordas: fundo liso ou degradê tem quase zero;
// até um @ miúdo tem umas 9 vezes o limite. Medido em 60 artes da Adimax.
const EDGE_STEP = 20;
export const FLAT_LIMIT = 0.001;

async function inflate(parts) {
  const source = new Blob(parts).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(source).arrayBuffer());
}

// Lê PNG comum (8 bits, sem entrelaçar). Outro tipo devolve null: quem chama segue para a IA.
export async function pngLuma(png) {
  const sign = [137, 80, 78, 71, 13, 10, 26, 10];
  if (!png || png.length < 45 || sign.some((v, i) => png[i] !== v)) return null;
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let width = 0, height = 0, type = -1, palette = null;
  const data = [];
  for (let at = 8; at + 12 <= png.length;) {
    const size = view.getUint32(at), name = String.fromCharCode(...png.subarray(at + 4, at + 8)), body = png.subarray(at + 8, at + 8 + size);
    if (name === "IHDR") {
      width = view.getUint32(at + 8); height = view.getUint32(at + 12); type = body[9];
      if (body[8] !== 8 || body[12] !== 0) return null;
    } else if (name === "PLTE") palette = body;
    else if (name === "IDAT") data.push(body);
    else if (name === "IEND") break;
    at += size + 12;
  }
  const bpp = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  if (!bpp || !width || !height || !data.length || (type === 3 && !palette)) return null;
  const raw = await inflate(data), line = width * bpp;
  if (raw.length < (line + 1) * height) return null;
  const px = new Uint8Array(line * height), luma = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (line + 1)], from = y * (line + 1) + 1, to = y * line;
    for (let x = 0; x < line; x++) {
      const a = x >= bpp ? px[to + x - bpp] : 0, b = y ? px[to + x - line] : 0, c = x >= bpp && y ? px[to + x - line - bpp] : 0;
      let add = 0;
      if (filter === 1) add = a;
      else if (filter === 2) add = b;
      else if (filter === 3) add = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      px[to + x] = raw[from + x] + add;
    }
    for (let x = 0; x < width; x++) {
      const i = to + x * bpp;
      let r = px[i], g = r, b = r;
      if (type === 3) { const k = px[i] * 3; r = palette[k]; g = palette[k + 1]; b = palette[k + 2]; }
      else if (type === 2 || type === 6) { g = px[i + 1]; b = px[i + 2]; }
      luma[y * width + x] = (r * 77 + g * 150 + b * 29) >> 8;
    }
  }
  return { width, height, luma };
}

export function edgeShare({ width, height, luma }) {
  let edges = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    if ((x && Math.abs(luma[i] - luma[i - 1]) >= EDGE_STEP) || (y && Math.abs(luma[i] - luma[i - width]) >= EDGE_STEP)) edges++;
  }
  return edges / (width * height);
}

// true = com certeza liso. false = tem alguma coisa ou não deu para medir (a IA decide).
export async function isFlatPng(png) {
  try {
    const image = await pngLuma(png);
    return Boolean(image) && edgeShare(image) < FLAT_LIMIT;
  } catch {
    return false;
  }
}
