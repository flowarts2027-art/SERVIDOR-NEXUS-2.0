"""Embalagem sem margem branca (Rodrigo, 10/12/2026).

Uso: python tirar_fundo.py campos.json

Para cada campo de embalagem (imagem, imagem1..20, fotoProduto, cardImage) que vem do Banco de imagens:
- foto com fundo branco (.jpg do Muse): tira o fundo com o rembg e salva um PNG transparente;
- foto já transparente (.png/.webp oficial): só corta a sobra transparente em volta, para a embalagem ficar maior.
O campo passa a apontar para o arquivo novo (file://). Se algo falhar, fica a foto original: o vídeo nunca quebra.
"""
import io, json, pathlib, re, sys, urllib.request

CAMPOS_EMB = re.compile(r"^(imagem\d{0,2}|fotoProduto|cardImage)$")


def baixar(url):
    # o Cloudflare recusa (403) download sem nome de navegador (10/12/2026)
    pedido = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) NexusReels/1.0"})
    with urllib.request.urlopen(pedido, timeout=60) as r:
        return r.read()


def main(caminho):
    campos = json.loads(pathlib.Path(caminho).read_text(encoding="utf-8"))
    try:
        from PIL import Image
    except ImportError:
        print("sem Pillow: embalagens ficam como vieram"); return
    sessao = None
    for k, v in list(campos.items()):
        if not CAMPOS_EMB.match(k) or not isinstance(v, str) or "/banco/" not in v:
            continue
        if not re.search(r"\.(jpe?g|png|webp)$", v, re.I):
            continue
        try:
            img = Image.open(io.BytesIO(baixar(v))).convert("RGBA")
            if re.search(r"\.jpe?g$", v, re.I):
                if sessao is None:
                    from rembg import new_session
                    sessao = new_session("isnet-general-use")
                from rembg import remove
                img = remove(img, session=sessao)
            caixa = img.getchannel("A").point(lambda a: 255 if a > 12 else 0).getbbox()
            if caixa:
                m = 12
                caixa = (max(0, caixa[0] - m), max(0, caixa[1] - m), min(img.width, caixa[2] + m), min(img.height, caixa[3] + m))
                img = img.crop(caixa)
            saida = pathlib.Path("/tmp") / ("emb-" + k + ".png")
            img.save(saida)
            campos[k] = saida.resolve().as_uri()
            print("ok:", k, v.rsplit("/", 1)[-1], img.size)
        except Exception as e:  # noqa: BLE001 - qualquer falha: fica a foto original
            print("ficou a original:", k, type(e).__name__, str(e)[:120])
    pathlib.Path(caminho).write_text(json.dumps(campos, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    main(sys.argv[1])
