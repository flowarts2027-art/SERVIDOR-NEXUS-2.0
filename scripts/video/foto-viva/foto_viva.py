"""Foto viva 3D (Rodrigo, 20/12/2026): a IA gratuita Depth Anything V2 Small lê a profundidade da foto
e a câmera "entra" na cena (o pet na frente, o fundo atrás). Saída: MP4 vertical 1080x1920.

Uso no modelo "foto-viva-3d" do Editor de Reels (sem texto; o texto fica no modelo):
  python foto_viva.py --campos /tmp/campos.json      troca campos["fotoPet"] (foto) pelo clipe 3D /tmp/foto-viva.mp4
Teste com texto:  python foto_viva.py FOTO SAIDA.mp4 "LINHA 1|LINHA 2" FONTE.ttf
Se a IA não carregar, o clipe sai só com o zoom e o movimento de câmera (o vídeo nunca quebra)."""
import sys, json, pathlib, subprocess, tempfile, urllib.request, numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont

def profundidade(caminho):
    try:
        from transformers import pipeline
    except Exception as e:  # noqa: BLE001
        print("sem a IA de profundidade:", e, file=sys.stderr)
        return None
    try:
        pipe = pipeline(task="depth-estimation", model="depth-anything/Depth-Anything-V2-Small-hf")
        saida = pipe(Image.open(caminho).convert("RGB"))
    except Exception as e:  # noqa: BLE001
        print("a IA de profundidade falhou:", e, file=sys.stderr)
        return None
    d = np.array(saida["predicted_depth"].squeeze(), dtype=np.float32)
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
    if not frase or t < 0.6: return frame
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
    seg = float(seg)
    src = cv2.imread(foto)
    if src is None: raise SystemExit("foto não abriu: " + foto)
    dp = profundidade(foto)
    if dp is None:  # plano B: tudo na mesma distância (só zoom e câmera andando)
        dp = np.full(src.shape[:2], 0.35, np.float32)
    d = cv2.resize(dp, (src.shape[1], src.shape[0]))
    src, d = enquadrar(src), enquadrar(d[..., None].repeat(3, 2))[..., 0]
    d = cv2.GaussianBlur(d, (0, 0), 9)                     # borda suave: menos rasgo
    H, W = src.shape[:2]; OH, OW = 1920, 1080
    ys, xs = np.mgrid[0:OH, 0:OW].astype(np.float32)
    cx, cy = W / 2, H / 2
    p = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{OW}x{OH}",
        "-r", str(fps), "-i", "-", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", saida],
        stdin=subprocess.PIPE)
    n = int(seg * fps)
    PERIODO = 6.0   # 20/12/2026 (Rodrigo: "cadê o 3D?"): câmera girando em volta do pet sem parar, uma volta a cada 6 s
    for i in range(n):
        t = i / fps
        th = 2 * np.pi * t / PERIODO
        entra = min(1.0, t / 1.2); entra = entra * entra * (3 - 2 * entra)   # começa parado e ganha movimento em 1,2 s
        zoom = float(1.06 + 0.07 * (1 - np.cos(th)) / 2)           # chega perto e afasta
        dx = float(160 * np.sin(th) * entra)                         # câmera vai de um lado ao outro
        dy = float(55 * np.sin(2 * th) * entra)
        push = float(0.16 * (1 - np.cos(th)) / 2 * entra)            # o pet "salta" para a frente quando a câmera chega perto
        bx = cx + (xs - OW / 2) / zoom; by = cy + (ys - OH / 2) / zoom
        dd = cv2.remap(d, bx, by, cv2.INTER_LINEAR)
        k = (dd - 0.3)                                       # perto anda mais, longe anda menos (sentido contrário)
        mx = bx + dx * k * 2.0 - (xs - OW / 2) / zoom * push * k
        my = by + dy * k * 2.0 - (ys - OH / 2) / zoom * push * k
        fr = cv2.remap(src, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
        fr = texto(fr, i / fps, frase, fonte)
        p.stdin.write(fr.tobytes())
    p.stdin.close(); p.wait()

def baixar(url, pasta):
    if "://" not in url or url.startswith("file://"):
        return url.replace("file://", "")
    destino = pathlib.Path(pasta) / ("pet" + (pathlib.Path(url.split("?")[0]).suffix or ".jpg"))
    pedido = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) NexusReels/1.0"})
    with urllib.request.urlopen(pedido, timeout=60) as r:
        destino.write_bytes(r.read())
    return str(destino)


def campos(caminho, saida="/tmp/foto-viva.mp4"):
    c = json.loads(pathlib.Path(caminho).read_text(encoding="utf-8"))
    foto = str(c.get("fotoPet") or "")
    if not foto or pathlib.Path(foto.split("?")[0]).suffix.lower() in (".mp4", ".webm", ".mov"):
        print("foto viva: sem foto do pet (ou já é vídeo), nada a fazer"); return
    try:
        local = baixar(foto, tempfile.mkdtemp(prefix="fv-"))
        main(local, saida, "", "", seg=30.0)
    except Exception as e:  # noqa: BLE001
        print("foto viva falhou, fica a foto parada:", e, file=sys.stderr); return
    c["fotoPet"] = saida
    pathlib.Path(caminho).write_text(json.dumps(c, ensure_ascii=False), encoding="utf-8")
    print("foto viva pronta:", saida)


if __name__ == "__main__":
    if sys.argv[1] == "--campos":
        campos(sys.argv[2])
    else:
        main(*sys.argv[1:5])
