"""Renderiza um modelo do HyperFrames (pasta com <nome>.html + registry-item.json) em MP4 vertical.

Uso:
  python render_modelo.py PASTA_DO_MODELO textos.json saida.mp4 [--gsap caminho/gsap.min.js] [--fps 30] [--quadros pasta]

- textos.json: {"idDoCampo": "valor", ...} com os campos de "variables" do registry-item.json.
  Campo de imagem com "" esconde a imagem (ex.: sem logo).
- O GSAP vem de um arquivo local (--gsap). No GitHub o workflow baixa pelo npm.
- Faz o papel do runtime do HyperFrames: entrega os textos (window.__hyperframes.getVariables),
  mostra/esconde cada cena pelo data-start/data-duration e avança a timeline quadro a quadro.
Precisa: python com playwright (chromium) e ffmpeg.
"""
import argparse, asyncio, json, pathlib, re, subprocess, sys, tempfile, time, urllib.request


def baixar(url, pasta):
    """Baixa o vídeo inteiro antes do ffmpeg (16/12/2026). Vídeo com o índice (moov) no fim, como os do Muse,
    quebrava lido direto do link ("Stream ends prematurely at 48"). Se não baixar, devolve o link."""
    if "://" not in url:
        return url
    destino = pathlib.Path(pasta) / ("entrada" + (pathlib.Path(url.split("?")[0]).suffix or ".mp4"))
    for tentativa in range(3):
        try:
            pedido = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) NexusReels/1.0"})
            with urllib.request.urlopen(pedido, timeout=60) as r:
                destino.write_bytes(r.read())
            if destino.stat().st_size > 1000:
                return str(destino)
        except Exception as e:  # noqa: BLE001
            print("não baixou", url, e, file=sys.stderr)
        time.sleep(2 * (tentativa + 1))
    return url


def ler_modelo(pasta):
    item = json.loads((pasta / "registry-item.json").read_text(encoding="utf-8"))
    html = next(f["path"] for f in item["files"] if f["path"].endswith(".html"))
    return item, pasta / html


async def medir_caixas(page):
    """Mede onde a embalagem começa e termina dentro da foto (24/12/2026): muitas têm borda vazia de até 31% embaixo e
    pareciam flutuar. Vale para <img data-caixa="chave">; o modelo lê em window.__caixas (esquerda, topo, direita, base, 0 a 1)."""
    caixas = {}
    try:
        import io
        import urllib.parse
        from PIL import Image
        for chave, src in await page.evaluate("""() => [...document.querySelectorAll('img[data-caixa]')]
                .filter(i => i.style.display !== 'none' && i.getAttribute('src')).map(i => [i.dataset.caixa, i.src])"""):
            try:
                if src.startswith("file://"):
                    dados = pathlib.Path(urllib.parse.unquote(urllib.parse.urlparse(src).path)).read_bytes()
                else:
                    pedido = urllib.request.Request(src, headers={"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) NexusReels/1.0"})
                    with urllib.request.urlopen(pedido, timeout=40) as resp:
                        dados = resp.read()
                im = Image.open(io.BytesIO(dados)).convert("RGBA")
                cx = im.getchannel("A").point(lambda v: 255 if v > 60 else 0).getbbox()
                if cx:
                    caixas[chave] = [cx[0] / im.width, cx[1] / im.height, cx[2] / im.width, cx[3] / im.height]
            except Exception as e:  # noqa: BLE001
                print("não medi a embalagem", chave, e, file=sys.stderr)
    except ImportError:
        print("sem Pillow: embalagens sem medida", file=sys.stderr)
    await page.evaluate("(c) => { window.__caixas = c; }", caixas)


SEEK_JS = """
(t) => {
  const root = document.querySelector('[data-composition-id]');
  const id = root.getAttribute('data-composition-id');
  const tl = (window.__timelines || {})[id];
  if (tl) tl.seek(t, false);
  document.querySelectorAll('[data-start][data-duration]').forEach(el => {
    if (el === root) return;
    const s = parseFloat(el.dataset.start), d = parseFloat(el.dataset.duration);
    el.style.visibility = (t >= s && t < s + d) ? 'visible' : 'hidden';
  });
  return !!tl;
}
"""


# troca o quadro só onde o pet está aparecendo (economiza tempo) e espera a foto carregar
TROCA_QUADRO_JS = """
(pares) => Promise.all(pares.flatMap(([k, src]) => [...document.querySelectorAll(`[data-var-src="${k}"]`)]
  .filter(el => el.style.display !== 'none' && getComputedStyle(el).opacity !== '0')
  .map(el => new Promise(r => { el.onload = el.onerror = r; el.src = src; setTimeout(r, 3000); }))))
"""


async def renderizar(pasta, textos, saida, gsap, fps, quadros):
    from playwright.async_api import async_playwright
    item, html = ler_modelo(pasta)
    w = (item.get("dimensions") or {}).get("width", 1080)
    h = (item.get("dimensions") or {}).get("height", 1920)
    dur = float(item.get("duration") or 10)
    imagens = {v["id"] for v in item.get("variables", []) if v.get("type") == "image"}

    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--no-sandbox"])
        page = await b.new_page(viewport={"width": w, "height": h})
        if gsap:
            corpo = pathlib.Path(gsap).read_bytes()
            await page.route("**/gsap*.js", lambda r: r.fulfill(body=corpo, content_type="application/javascript"))
        await page.add_init_script(
            "window.__hyperframes = {getVariables: () => (%s)};" % json.dumps(textos, ensure_ascii=False))
        await page.goto(html.resolve().as_uri())
        await page.evaluate("document.fonts.ready")
        # vídeo curto no lugar de uma foto (ex.: pet comendo, 10/12/2026): o ffmpeg tira os quadros e,
        # a cada quadro do Reels, a foto do campo vira o quadro certo do vídeo (em loop). O modelo nem percebe.
        videos = {}
        for chave in imagens & set(textos):
            val = str(textos[chave] or "")
            if re.search(r"\.(mp4|webm|mov)(\?|$)", val, re.I):
                nome = re.sub(r"[^a-z0-9-]", "", pathlib.Path(val.split("?")[0]).stem.lower())[:60]
                pasta_q = pathlib.Path(tempfile.mkdtemp(prefix="vid-" + chave + "-" + nome + "-"))
                entrada = baixar(val, pasta_q)
                r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-t", "20", "-i", entrada, "-vf",
                                    f"fps={fps},scale=1080:-2", "-q:v", "4", str(pasta_q / "f%04d.jpg")])
                qs = sorted(pasta_q.glob("f*.jpg"))
                if r.returncode or not qs:
                    print("vídeo do campo", chave, "não abriu:", val, file=sys.stderr)
                    textos[chave] = ""  # vídeo com defeito: o campo fica vazio em vez de quebrar o Reels
                    continue
                videos[chave] = [q.resolve().as_uri() for q in qs]
                textos[chave] = videos[chave][0]
        # vídeo que já vem no modelo (12/12/2026, ex.: celulares mostrando Reels no "Reels todo dia"): campo de
        # imagem sem valor cujo src padrão é um .mp4 da pasta do modelo também vira quadros, igual ao vídeo do campo.
        for chave in imagens - set(videos) - {k for k in textos if textos[k] not in (None,)}:
            src = await page.evaluate("""(k) => { const el = document.querySelector(`[data-var-src="${k}"]`);
                return el ? el.getAttribute('src') || '' : ''; }""", chave)
            if not re.search(r"\.(mp4|webm|mov)$", src or "", re.I) or "://" in src:
                continue
            arq = (pasta / src).resolve()
            if not arq.exists():
                continue
            pasta_q = pathlib.Path(tempfile.mkdtemp(prefix="vidm-" + chave + "-"))
            r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-t", "30", "-i", str(arq), "-vf", f"fps={fps}",
                                "-q:v", "4", str(pasta_q / "f%04d.jpg")])
            qs = sorted(pasta_q.glob("f*.jpg"))
            if r.returncode or not qs:
                continue
            videos[chave] = [q.resolve().as_uri() for q in qs]
            textos[chave] = videos[chave][0]
        # imagens dos campos: valor "" esconde; caminho relativo vale a partir da pasta do modelo
        for chave in imagens & set(textos):
            val = textos[chave]
            await page.evaluate(
                """([k, v]) => document.querySelectorAll(`[data-var-src="${k}"]`).forEach(el => {
                       if (!v) el.style.display = 'none'; else el.src = v; })""", [chave, val])
        # espera as imagens carregarem (fotos vindas do Nexus) antes do primeiro quadro
        await page.evaluate("""() => Promise.all([...document.images].map(i => i.complete ? 0 :
                               new Promise(r => { i.onload = i.onerror = r; setTimeout(r, 15000); })))""")
        await medir_caixas(page)
        if not await page.evaluate(SEEK_JS, 0):
            sys.exit("timeline do modelo não carregou (GSAP faltando?)")
        # modelo com duração que muda (ex.: Vitrine com mais ou menos embalagens) avisa o tempo certo
        real = await page.evaluate("window.__duracaoReal || 0")
        if real and 3 <= float(real) <= 90:
            dur = float(real)
        # narração mais longa que o modelo (10/12/2026): o modelo que sabe crescer já avisou o tempo certo;
        # o que não sabe fica em câmera lenta até no máximo 2x, para a voz nunca ser cortada.
        lento = 1.0
        try:
            alvo = float(textos.get("duracaoAlvo") or 0)
        except (TypeError, ValueError):
            alvo = 0.0
        if alvo and alvo > dur + 0.5:
            lento = min(2.0, alvo / dur)
            dur = dur * lento
        total = int(round(dur * fps))
        # cena de cada vídeo (12/12/2026): o modelo que avisa onde cada vídeo aparece faz o vídeo começar com a cena
        cenas = await page.evaluate("window.__cenasVideo || {}") or {}
        # sons nos cortes (24/12/2026): o modelo diz o segundo e o tipo; o sons.py monta a trilha com isso
        sons = await page.evaluate("window.__sons || []") or []
        pathlib.Path(str(saida) + ".sons.json").write_text(json.dumps(
            {"duracao": dur, "sons": [[round(float(s[0]) * lento, 3), str(s[1]), float(s[2]) if len(s) > 2 else 1.0] for s in sons]}))

        def quadro_video(chave, n, t, i):
            c = cenas.get(chave)
            if not c or n < 2:
                return i % n  # modelo antigo: loop como antes
            ini, fim = float(c[0]), float(c[1])
            local = max(0.0, t - ini) * lento * fps  # quadros desde o começo da cena
            cena = max(1.0, (fim - ini) * lento * fps)
            vel = min(1.0, max(0.45, n / cena))  # câmera lenta até ~2,2x para o vídeo caber na cena
            p = int(local * vel)
            # 16/12/2026 (Rodrigo: o cão levantava a cabeça e abaixava de novo, "deu ideia de emenda"): o vídeo
            # nunca volta nem recomeça; se a cena for mais longa, fica no último quadro (o zoom lento do modelo continua)
            return min(p, n - 1)
        ff = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "image2pipe", "-framerate", str(fps),
                               "-c:v", "mjpeg", "-i", "-", "-c:v", "libx264", "-pix_fmt", "yuv420p",
                               "-preset", "veryfast", "-crf", "20", "-movflags", "+faststart", str(saida)],
                              stdin=subprocess.PIPE)
        if quadros:
            pathlib.Path(quadros).mkdir(parents=True, exist_ok=True)
        for i in range(total):
            t = i / fps / lento
            await page.evaluate(SEEK_JS, t)
            if videos:
                await page.evaluate(TROCA_QUADRO_JS, [[k, q[quadro_video(k, len(q), t, i)]] for k, q in videos.items()])
            img = await page.screenshot(type="jpeg", quality=92)
            ff.stdin.write(img)
            if quadros and i % fps == 0:  # 1 quadro por segundo para conferir
                (pathlib.Path(quadros) / f"q{i // fps:02d}.jpg").write_bytes(img)
        ff.stdin.close()
        ff.wait()
        await b.close()
    print(f"ok: {saida} ({total} quadros, {dur}s)")


if __name__ == "__main__":
    a = argparse.ArgumentParser()
    a.add_argument("pasta"); a.add_argument("textos"); a.add_argument("saida")
    a.add_argument("--gsap"); a.add_argument("--fps", type=int, default=30); a.add_argument("--quadros")
    x = a.parse_args()
    textos = json.loads(pathlib.Path(x.textos).read_text(encoding="utf-8"))
    asyncio.run(renderizar(pathlib.Path(x.pasta), textos, x.saida, x.gsap, x.fps, x.quadros))
