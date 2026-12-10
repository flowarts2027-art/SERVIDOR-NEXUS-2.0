"""Baixa as embalagens oficiais da Adimax (adimax.com.br) em alta resolução para o banco de imagens do Nexus.

Usa a lista completa de produtos do próprio site (sitemap) e a imagem principal de cada página (og:image),
no arquivo original. Linhas: Fórmula Natural, Origens e Magnus. A Qualidy NUNCA entra (regra do Rodrigo).
Saída: banco/adimax/<linha>/<especie>/<produto>.<ext> + banco/adimax/indice.json
Roda no GitHub Actions (tem internet): python scripts/banco-imagens/baixar_adimax.py
"""
import html, json, pathlib, re, sys, time, urllib.request

SAIDA = pathlib.Path("banco/adimax")
UA = {"User-Agent": "Mozilla/5.0 (Nexus banco de imagens; contato flowarts.com.br)"}
LINHAS = [("formula-natural", "Fórmula Natural"), ("origens", "Origens"), ("magnus", "Magnus")]
SITEMAPS = ["https://adimax.com.br/sitemap_index.xml", "https://adimax.com.br/wp-sitemap.xml", "https://adimax.com.br/sitemap.xml"]


def get(url, binario=False):
    erro = None
    for tentativa in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=40) as r:
                d = r.read()
                return d if binario else d.decode("utf-8", "replace")
        except Exception as e:  # noqa: BLE001
            erro = e
            time.sleep(2 + 3 * tentativa)
    raise erro


def links_de_produto():
    vistos, fila, produtos = set(), list(SITEMAPS), []
    while fila:
        u = fila.pop(0)
        if u in vistos:
            continue
        vistos.add(u)
        try:
            xml = get(u)
        except Exception:  # noqa: BLE001
            continue
        for loc in re.findall(r"<loc>\s*([^<\s]+)\s*</loc>", xml):
            loc = html.unescape(loc)
            if loc.endswith(".xml") and ("produto" in loc or "product" in loc or "index" in loc or "sitemap" in loc and "post" in loc):
                fila.append(loc)
            elif "/produto/" in loc:
                produtos.append(loc)
    return sorted(set(produtos))


def maior_versao(url):
    original = re.sub(r"-\d{2,4}x\d{2,4}(?=\.(?:png|jpe?g|webp)$)", "", url)
    for u in dict.fromkeys([original, url]):
        try:
            return u, get(u, True)
        except Exception:  # noqa: BLE001
            continue
    return None, None


def classificar(link, titulo):
    t = (link + " " + titulo).lower()
    if "qualidy" in t:
        return None
    linha = next((n for s, n in LINHAS if s in t or n.lower() in t), None)
    if not linha:
        return None
    esp = "gatos" if re.search(r"gato|felin", t) else "caes" if re.search(r"c[aã]es|c[aã]o|canin|dog", t) else "outros"
    return linha, esp


def main():
    links = links_de_produto()
    print("produtos no sitemap:", len(links))
    indice = []
    for link in links:
        try:
            pag = get(link)
        except Exception:  # noqa: BLE001
            print("  falhou:", link); continue
        titulo = html.unescape((re.search(r'<meta property="og:title" content="([^"]+)"', pag) or re.search(r"<title>([^<]+)", pag)).group(1))
        titulo = re.sub(r"\s*[-|–]\s*Adimax.*$", "", titulo).strip()
        cls = classificar(link, titulo)
        if not cls:
            continue
        img = re.search(r'<meta property="og:image" content="([^"]+)"', pag)
        if not img:
            print("  sem imagem:", link); continue
        fonte, dados = maior_versao(html.unescape(img.group(1)))
        if not dados:
            print("  imagem não baixou:", link); continue
        linha, esp = cls
        pasta = re.sub(r"[^a-z]", "-", linha.lower().replace("ó", "o")).strip("-")
        ext = fonte.rsplit(".", 1)[-1].lower().replace("jpeg", "jpg")
        nome_arq = link.rstrip("/").split("/")[-1][:90]
        destino = SAIDA / pasta / esp / f"{nome_arq}.{ext}"
        destino.parent.mkdir(parents=True, exist_ok=True)
        destino.write_bytes(dados)
        indice.append({"linha": linha, "especie": esp, "nome": titulo, "produto": link, "arquivo": str(destino),
                       "fonte": fonte, "bytes": len(dados)})
        time.sleep(0.4)
    SAIDA.mkdir(parents=True, exist_ok=True)
    (SAIDA / "indice.json").write_text(json.dumps(indice, ensure_ascii=False, indent=1), encoding="utf-8")
    from collections import Counter
    print(Counter((i["linha"], i["especie"]) for i in indice))
    print("total", len(indice))
    if not indice:
        sys.exit(1)


if __name__ == "__main__":
    main()
