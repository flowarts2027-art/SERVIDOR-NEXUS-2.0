"""Fábrica de Reels do Nexus CRM (Rodrigo, 09/12/2026).

Uso:  python render.py            -> renderiza todas as cenas e monta reel-final.mp4
      python render.py 3          -> renderiza só a cena 3 (0 a 4) e monta de novo
      python render.py --shots 2.5 14 23  -> só tira fotos desses segundos (para conferir antes)

Precisa: Python com playwright (pip install playwright && playwright install chromium) e ffmpeg.
Coloque na mesma pasta: voz.mp3 (narração do Muse) e musica.wav (música de fundo).
Os tempos de cada cena ficam em DUR, aqui e em window.DUR no reel.html (os dois iguais).
"""
import asyncio, os, shutil, subprocess, sys
from pathlib import Path
from playwright.async_api import async_playwright

HERE = Path(__file__).resolve().parent
FPS = 30
DUR = [4.4, 6.45, 5.45, 7.9, 4.4]          # gancho, notícia, virada, produto, chamada
MUSIC_VOLUME = 0.16


def chrome():
    for p in ("/usr/bin/google-chrome", r"C:\Program Files\Google\Chrome\Application\chrome.exe"):
        if os.path.exists(p):
            return p
    return None  # usa o Chromium do playwright


async def run(only, shots):
    async with async_playwright() as p:
        exe = chrome()
        b = await p.chromium.launch(executable_path=exe, args=["--no-sandbox"]) if exe else await p.chromium.launch()
        pg = await b.new_page(viewport={"width": 1080, "height": 1920})
        await pg.goto((HERE / "reel.html").as_uri())
        await pg.wait_for_timeout(600)
        if shots:
            for t in shots:
                await pg.evaluate(f"render({t})")
                await pg.screenshot(path=str(HERE / f"shot_{t}.jpg"), type="jpeg", quality=85)
            await b.close()
            return
        start = 0.0
        for i, d in enumerate(DUR):
            n = round(d * FPS)
            if i in only:
                tmp = HERE / f"scene{i}.tmp.mp4"
                ff = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "image2pipe", "-framerate", str(FPS),
                                       "-c:v", "mjpeg", "-i", "-", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
                                       "-pix_fmt", "yuv420p", "-r", str(FPS), str(tmp)], stdin=subprocess.PIPE)
                for f in range(n):
                    await pg.evaluate(f"render({start + f / FPS})")
                    ff.stdin.write(await pg.screenshot(type="jpeg", quality=92))
                ff.stdin.close()
                if ff.wait() == 0:
                    os.replace(tmp, HERE / f"scene{i}.mp4")
                print("cena", i, "ok", flush=True)
            start += n / FPS
        await b.close()


def montar():
    lista = HERE / "list.txt"
    lista.write_text("".join(f"file 'scene{i}.mp4'\n" for i in range(len(DUR))))
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(lista), "-c", "copy",
                    str(HERE / "video.mp4")], check=True)
    total = sum(round(d * FPS) for d in DUR) / FPS
    voz, musica = HERE / "voz.mp3", HERE / "musica.wav"
    if not voz.exists():
        shutil.copy(HERE / "video.mp4", HERE / "reel-final.mp4")
        print("sem voz.mp3: reel-final.mp4 saiu sem som")
        return
    cmd = ["ffmpeg", "-v", "error", "-y", "-i", str(HERE / "video.mp4"), "-i", str(voz)]
    if musica.exists():
        cmd += ["-i", str(musica), "-filter_complex",
                f"[2:a]volume={MUSIC_VOLUME},afade=t=out:st={total - 1.2:.2f}:d=1.2[m];[1:a][m]amix=inputs=2:duration=longest:normalize=0,atrim=0:{total:.2f}[a]",
                "-map", "0:v", "-map", "[a]"]
    else:
        cmd += ["-map", "0:v", "-map", "1:a"]
    cmd += ["-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", str(HERE / "reel-final.mp4")]
    subprocess.run(cmd, check=True)
    print("pronto: reel-final.mp4")


if __name__ == "__main__":
    args = sys.argv[1:]
    if args[:1] == ["--shots"]:
        asyncio.run(run([], [float(x) for x in args[1:]]))
    else:
        asyncio.run(run([int(x) for x in args] or list(range(len(DUR))), []))
        montar()
