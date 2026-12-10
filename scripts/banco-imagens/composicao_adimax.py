"""Lê, no site oficial da Adimax, a composição, as vitaminas, os níveis de garantia e os destaques de cada ração.
Só guarda o texto do site (fonte oficial) para o Editor de Reels mostrar ingredientes verdadeiros. Não publica nada."""
import json, pathlib, re, time, urllib.request
from html.parser import HTMLParser

class Texto(HTMLParser):
    BLOCO = {"p", "li", "h1", "h2", "h3", "h4", "h5", "td", "th", "tr", "div", "br", "strong", "span"}
    def __init__(s): super().__init__(); s.linhas = [""]; s.fora = 0
    def handle_starttag(s, t, a):
        if t in ("script", "style", "noscript", "svg"): s.fora += 1
        if t in s.BLOCO: s.linhas.append("")
    def handle_endtag(s, t):
        if t in ("script", "style", "noscript", "svg"): s.fora -= 1
        if t in s.BLOCO: s.linhas.append("")
    def handle_data(s, d):
        if not s.fora: s.linhas[-1] += d

produtos = json.load(open(pathlib.Path(__file__).with_name("produtos_adimax.json")))
saida = []
for p in produtos:
    try:
        req = urllib.request.Request(p["produto"], headers={"User-Agent": "Mozilla/5.0 (Nexus banco)"})
        html = urllib.request.urlopen(req, timeout=30).read().decode("utf-8", "replace")
        t = Texto(); t.feed(html)
        linhas = [re.sub(r"\s+", " ", l).strip() for l in t.linhas]
        linhas = [l for l in linhas if l]
        # do título do produto até o rodapé
        ini = next((i for i, l in enumerate(linhas) if l.lower() == p["nome"].lower()), 0)
        fim = next((i for i, l in enumerate(linhas) if i > ini and re.match(r"(produtos relacionados|veja também|você também pode gostar)", l, re.I)), len(linhas))
        saida.append({**p, "texto": linhas[ini:fim][:220]})
    except Exception as e:
        saida.append({**p, "erro": str(e)[:200]})
    time.sleep(0.4)
pathlib.Path("composicao").mkdir(exist_ok=True)
json.dump(saida, open("composicao/adimax_composicao.json", "w"), ensure_ascii=False, indent=1)
print(len(saida), "produtos;", sum(1 for s in saida if "erro" in s), "com erro")
