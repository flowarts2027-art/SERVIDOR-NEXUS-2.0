"""Baixa as embalagens oficiais da Adimax (site adimax.com.br) em alta resolução para o banco de imagens do Nexus.

Linhas: Fórmula Natural, Origens e Magnus (cães e gatos). A Qualidy NUNCA entra (regra do Rodrigo).
Saída: banco/adimax/<linha>/<especie>/<produto>.<ext> + banco/adimax/indice.json
Roda no GitHub Actions (tem internet): python scripts/banco-imagens/baixar_adimax.py
"""
import json, pathlib, re, sys, time, urllib.request, html

LINHAS = {"formula-natural": "Fórmula Natural", "origens": "Origens", "magnus": "Magnus"}
ESPECIES = {"para-caes": "caes", "para-gatos": "gatos"}
SAIDA = pathlib.Path("banco/adimax")
UA = {"User-Agent": "Mozilla/5.0 (Nexus banco de imagens; contato flowarts.com.br)"}


def get(url, binario=False):
    for tentativa in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=40) as r:
                dados = r.read()
                return dados if binario else dados.decode("utf-8", "replace")
        except Exception as e:  # noqa: BLE001
            erro = e
            time.sleep(2 + tentativa * 3)
    raise erro


def maior_versao(url):
    """Tenta o arquivo original (sem o -800x1337 no nome); se não existir, fica com o maior que apareceu."""
    original = re.sub(r"-\d{2,4}x\d{2,4}(?=\.(?:png|jpe?g|webp)$)", "", url)
    for u in ([original] if original != url else []) + [url]:
        try:
            return u, get(u, True)
        except Exception:  # noqa: BLE001
            continue
    return None, None


def produtos_da_pagina(texto):
    """Cada produto da lista: link /produto/... e a imagem de wp-content/uploads mais próxima depois dele."""
    texto = html.unescape(texto)
    achados = []
    for m in re.finditer(r'href="(https://adimax\.com\.br/produto/[^"]+)"', texto):
        link = m.group(1)
        if any(link == a["link"] for a in achados):
            continue
        trecho = texto[m.end(): m.end() + 4000]
        imgs = re.findall(r'(https://adimax\.com\.br/wp-content/uploads/[^"\s\')]+?\.(?:png|jpe?g|webp))', trecho)
        if not imgs:
            continue
        nome = re.search(r'title="([^"]+)"|alt="([^"]+)"', trecho)
        achados.append({"link": link, "imagem": imgs[0], "nome": (nome.group(1) or nome.group(2)).strip() if nome else ""})
    return achados


def nome_do_link(link):
    s = link.rstrip("/").split("/")[-1]
    s = re.sub(r"-\d+$", "", s).replace("-", " ")
    return s[:1].upper() + s[1:]


def slug(link):
    return link.rstrip("/").split("/")[-1][:90]


def main():
    indice = []
    for linha, nome_linha in LINHAS.items():
        for esp, pasta in ESPECIES.items():
            itens = []
            for n in range(1, 15):  # a lista mostra 12 por página
                url = f"https://adimax.com.br/{linha}/{esp}" + ("" if n == 1 else f"/page/{n}/")
                try:
                    pagina = get(url)
                except Exception:  # noqa: BLE001
                    break
                novos = [x for x in produtos_da_pagina(pagina) if all(x["link"] != y["link"] for y in itens)]
                if not novos:
                    break
                itens += novos
            print(f"{nome_linha} / {pasta}: {len(itens)} produtos")
            for it in itens:
                if "qualidy" in it["link"].lower():
                    continue
                fonte, dados = maior_versao(it["imagem"])
                if not dados:
                    print("  sem imagem:", it["link"]); continue
                ext = fonte.rsplit(".", 1)[-1].lower().replace("jpeg", "jpg")
                destino = SAIDA / linha / pasta / f"{slug(it['link'])}.{ext}"
                destino.parent.mkdir(parents=True, exist_ok=True)
                destino.write_bytes(dados)
                indice.append({"linha": nome_linha, "especie": pasta, "nome": it["nome"] or nome_do_link(it["link"]), "produto": it["link"],
                               "arquivo": str(destino), "fonte": fonte, "bytes": len(dados)})
                time.sleep(0.5)
    SAIDA.mkdir(parents=True, exist_ok=True)
    (SAIDA / "indice.json").write_text(json.dumps(indice, ensure_ascii=False, indent=1), encoding="utf-8")
    print("total", len(indice))
    if not indice:
        sys.exit(1)


if __name__ == "__main__":
    main()
