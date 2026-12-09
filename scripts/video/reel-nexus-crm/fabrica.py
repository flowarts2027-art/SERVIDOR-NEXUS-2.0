"""Fábrica de Reels (modo econômico, 09/12/2026).

Uso:  python fabrica.py PASTA            -> monta PASTA/reel-final.mp4 e PASTA/resumo.jpg
      python fabrica.py PASTA --resumo   -> só o resumo (1 imagem com 8 quadros), para conferir antes

PASTA tem: cenas.json (o Muse escreve), voz.mp3, musica.wav e os clipes citados no cenas.json.
Precisa: python com playwright (pip install playwright && playwright install chromium) e ffmpeg.
Se a soma dos "dur" não bater com a voz, as cenas são esticadas ou encolhidas na mesma proporção.
"""
import asyncio, json, os, re, shutil, subprocess, sys
from pathlib import Path
from playwright.async_api import async_playwright

HERE = Path(__file__).resolve().parent
FPS = 30


def dur(f):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(f)],
                         capture_output=True, text=True).stdout.strip()
    return float(out or 0)


def chrome():
    for p in ("/usr/bin/google-chrome", r"C:\Program Files\Google\Chrome\Application\chrome.exe"):
        if os.path.exists(p):
            return p
    return None


def preparar(pasta):
    cfg = json.loads((pasta / "cenas.json").read_text(encoding="utf-8"))
    voz = pasta / cfg.get("voz", "voz.mp3")
    total_voz = dur(voz) + 0.3 if voz.exists() else None
    soma = sum(c["dur"] for c in cfg["cenas"])
    if total_voz and abs(soma - total_voz) > 0.2:
        k = total_voz / soma
        for c in cfg["cenas"]:
            c["dur"] = round(c["dur"] * k, 2)
    frames = HERE / "frames"
    shutil.rmtree(frames, ignore_errors=True)
    for c in cfg["cenas"]:
        if not c.get("clip"):
            continue
        nome = re.sub(r"\W", "_", c["clip"])
        dest = frames / nome
        dest.mkdir(parents=True, exist_ok=True)
        clip = pasta / c["clip"]
        usar = float(c.get("usar_ate", dur(clip)))       # ex.: usar só os 3 primeiros segundos de um clipe com defeito
        lento = max(1.0, c["dur"] / usar)                 # estica o clipe se a cena for maior
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-t", str(usar), "-i", str(clip), "-vf",
                        f"setpts={lento:.3f}*PTS,fps={FPS},scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920",
                        "-q:v", "3", str(dest / "%03d.jpg")], check=True)
        c["_frames"] = len(list(dest.glob("*.jpg")))
    return cfg


async def pagina(p, cfg):
    exe = chrome()
    b = await p.chromium.launch(executable_path=exe, args=["--no-sandbox"]) if exe else await p.chromium.launch()
    pg = await b.new_page(viewport={"width": 1080, "height": 1920})
    await pg.goto((HERE / "engine.html").as_uri())
    await pg.evaluate("c => build(c)", cfg)
    await pg.wait_for_timeout(400)
    return b, pg


async def quadro(pg, t):
    await pg.evaluate(f"render({t})")
    await pg.evaluate("Promise.all([...document.querySelectorAll('img')].map(i=>i.decode().catch(()=>0)))")
    return await pg.screenshot(type="jpeg", quality=92)


async def resumo(cfg, pasta):
    from PIL import Image
    import io
    async with async_playwright() as p:
        b, pg = await pagina(p, cfg)
        tot = sum(c["dur"] for c in cfg["cenas"])
        ims = [Image.open(io.BytesIO(await quadro(pg, tot * (k + 0.5) / 8))).resize((240, 427)) for k in range(8)]
        await b.close()
    s = Image.new("RGB", (240 * 8, 427))
    for k, im in enumerate(ims):
        s.paste(im, (k * 240, 0))
    s.save(pasta / "resumo.jpg", quality=85)


async def montar(cfg, pasta):
    out = pasta / "_cenas"
    out.mkdir(exist_ok=True)
    async with async_playwright() as p:
        b, pg = await pagina(p, cfg)
        start = 0.0
        for i, c in enumerate(cfg["cenas"]):
            n = round(c["dur"] * FPS)
            tmp = out / f"c{i}.tmp.mp4"
            ff = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "image2pipe", "-framerate", str(FPS), "-c:v", "mjpeg",
                                   "-i", "-", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p",
                                   "-r", str(FPS), str(tmp)], stdin=subprocess.PIPE)
            for f in range(n):
                ff.stdin.write(await quadro(pg, start + f / FPS))
            ff.stdin.close()
            if ff.wait() == 0:
                os.replace(tmp, out / f"c{i}.mp4")
            start += n / FPS
            print("cena", i + 1, "de", len(cfg["cenas"]), flush=True)
        await b.close()
    (out / "lista.txt").write_text("".join(f"file 'c{i}.mp4'\n" for i in range(len(cfg["cenas"]))))
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(out / "lista.txt"), "-c", "copy",
                    str(out / "video.mp4")], check=True)
    total = start
    voz, musica = pasta / cfg.get("voz", "voz.mp3"), pasta / cfg.get("musica", "musica.wav")
    cmd = ["ffmpeg", "-v", "error", "-y", "-i", str(out / "video.mp4")]
    if voz.exists() and musica.exists():
        cmd += ["-i", str(voz), "-i", str(musica), "-filter_complex",
                f"[2:a]volume={cfg.get('volume_musica', 0.16)},afade=t=out:st={total - 1.2:.2f}:d=1.2[m];"
                f"[1:a][m]amix=inputs=2:duration=longest:normalize=0,atrim=0:{total:.2f}[a]", "-map", "0:v", "-map", "[a]"]
    elif voz.exists():
        cmd += ["-i", str(voz), "-map", "0:v", "-map", "1:a"]
    cmd += ["-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", str(pasta / "reel-final.mp4")]
    subprocess.run(cmd, check=True)
    shutil.rmtree(out, ignore_errors=True)
    print("pronto:", pasta / "reel-final.mp4")


if __name__ == "__main__":
    pasta = Path(sys.argv[1]).resolve()
    cfg = preparar(pasta)
    asyncio.run(resumo(cfg, pasta))
    if "--resumo" not in sys.argv:
        asyncio.run(montar(cfg, pasta))
