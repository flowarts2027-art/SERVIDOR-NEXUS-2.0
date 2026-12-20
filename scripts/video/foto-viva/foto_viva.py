"""Foto viva 3D (teste 20/12/2026): a IA Depth Anything V2 Small lê a profundidade da foto
e a câmera "entra" na cena (o pet na frente, o fundo atrás). Saída: MP4 vertical 1080x1920."""
import sys, subprocess, numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont

def profundidade(caminho):
    from transformers import pipeline
    pipe = pipeline(task="depth-estimation", model="depth-anything/Depth-Anything-V2-Small-hf")
    d = np.array(pipe(Image.open(caminho).convert("RGB"))["predicted_depth"].squeeze(), dtype=np.float32)
    d = (d - d.min()) / (d.max() - d.min() + 1e-6)          # 1 = perto
    return d

def enquadrar(img, W=1080, H=1920, folga=1.18):
    h, w = img.shape[:2]
    s = max(W * folga / w, H * folga / h)
    img = cv2.resize(img, (int(w * s), int(h * s)), interpolation=cv2.INTER_CUBIC)
    h, w = img.shape[:2]
    y0, x0 = (h - int(H * folga)) // 2, (w - int(W * folga)) // 2
    return img[y0:y0 + int(H * folga), x0:x0 + int(W * folga)]

def texto(frame, t, frase, fonte):
    if t < 0.6: return frame
    a = min(1.0, (t - 0.6) / 0.5)
    img = Image.fromarray(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)).convert("RGBA")
    camada = Image.new("RGBA", img.size, (0, 0, 0, 0)); dr = ImageDraw.Draw(camada)
    tam = 104
    while True:   # diminui até a linha mais larga caber em 960 px
        f = ImageFont.truetype(fonte, tam)
        try: f.set_variation_by_name("ExtraBold")
        except Exception: pass
        if max(dr.textlength(l, font=f) for l in frase.split("|")) <= 960 or tam <= 60: break
        tam -= 4
    # sombra escura no pé da tela para o texto ler em qualquer foto
    grad = np.zeros((1920, 1080), np.uint8); grad[1250:] = np.linspace(0, int(190 * a), 670)[:, None].astype(np.uint8)
    camada.putalpha(Image.fromarray(grad)); dr = ImageDraw.Draw(camada)
    y = 1480 + int((1 - a) * 60)          # embaixo, no chão: nunca em cima do pet
    for i, linha in enumerate(frase.split("|")):
        bw = dr.textlength(linha, font=f); x = (1080 - bw) / 2; yy = y + i * 110
        dr.text((x + 5, yy + 6), linha, font=f, fill=(0, 0, 0, int(170 * a)), stroke_width=8, stroke_fill=(0, 0, 0, int(120 * a)))
        dr.text((x, yy), linha, font=f, fill=(255, 255, 255, int(255 * a)))
    return cv2.cvtColor(np.array(Image.alpha_composite(img, camada).convert("RGB")), cv2.COLOR_RGB2BGR)

def main(foto, saida, frase, fonte, seg=6.0, fps=30):
    src = cv2.imread(foto)
    d = cv2.resize(profundidade(foto), (src.shape[1], src.shape[0]))
    src, d = enquadrar(src), enquadrar(d[..., None].repeat(3, 2))[..., 0]
    d = cv2.GaussianBlur(d, (0, 0), 6)                     # borda suave: menos rasgo
    H, W = src.shape[:2]; OH, OW = 1920, 1080
    ys, xs = np.mgrid[0:OH, 0:OW].astype(np.float32)
    cx, cy = W / 2, H / 2
    p = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{OW}x{OH}",
        "-r", str(fps), "-i", "-", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", saida],
        stdin=subprocess.PIPE)
    n = int(seg * fps)
    for i in range(n):
        t = i / (n - 1); e = t * t * (3 - 2 * t)           # suave no começo e no fim
        zoom = 1.0 + 0.16 * e                              # câmera chegando perto
        dx, dy = -130 * (e - 0.5), -50 * (e - 0.5)          # câmera andando de lado
        # ponto da foto que cai em cada pixel da tela, sem o efeito de profundidade
        bx = cx + (xs - OW / 2) / zoom; by = cy + (ys - OH / 2) / zoom
        dd = cv2.remap(d, bx, by, cv2.INTER_LINEAR)
        k = (dd - 0.35)                                    # perto anda mais, longe anda menos
        mx = bx + dx * k * 2.2 - (xs - OW / 2) / zoom * 0.10 * e * k
        my = by + dy * k * 2.2 - (ys - OH / 2) / zoom * 0.10 * e * k
        fr = cv2.remap(src, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
        fr = texto(fr, i / fps, frase, fonte)
        p.stdin.write(fr.tobytes())
    p.stdin.close(); p.wait()

if __name__ == "__main__":
    main(*sys.argv[1:5])
