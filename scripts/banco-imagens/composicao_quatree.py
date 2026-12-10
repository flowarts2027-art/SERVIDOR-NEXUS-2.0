"""Lê, no site oficial da Quatree, a composição, a proteína e as vitaminas de cada produto (cães e gatos).
Parte das páginas de categoria, segue as linhas e guarda o texto das páginas com "COMPOSIÇÃO BÁSICA". Não publica nada."""
import json, pathlib, re, time, urllib.request, urllib.parse, urllib.error
from html.parser import HTMLParser

BASE = "https://www.quatreepet.com.br"
class Pag(HTMLParser):
    BLOCO = {"p", "li", "h1", "h2", "h3", "h4", "h5", "h6", "td", "th", "tr", "div", "br", "span", "strong"}
    def __init__(s): super().__init__(); s.linhas = [""]; s.links = []; s.fora = 0
    def handle_starttag(s, t, a):
        if t in ("script", "style", "noscript", "svg"): s.fora += 1
        if t == "a":
            h = dict(a).get("href") or ""
            if h: s.links.append(h)
        if t in s.BLOCO: s.linhas.append("")
    def handle_endtag(s, t):
        if t in ("script", "style", "noscript", "svg"): s.fora -= 1
        if t in s.BLOCO: s.linhas.append("")
    def handle_data(s, d):
        if not s.fora: s.linhas[-1] += d

def ler(url):
    seguro = urllib.parse.quote(url, safe=":/%?=&")
    for tentativa in range(5):  # o site bloqueia pedidos rápidos (429): espera e tenta de novo
        try:
            req = urllib.request.Request(seguro, headers={"User-Agent": "Mozilla/5.0 (Nexus banco)"})
            html = urllib.request.urlopen(req, timeout=30).read().decode("utf-8", "replace")
            break
        except urllib.error.HTTPError as e:
            if e.code != 429 or tentativa == 4: raise
            time.sleep(25 * (tentativa + 1))
    p = Pag(); p.feed(html)
    linhas = [re.sub(r"\s+", " ", l).strip() for l in p.linhas]
    links = set()
    for h in p.links:
        u = urllib.parse.urljoin(url, h).split("#")[0].split("?")[0]
        if u.startswith(BASE) or u.startswith(BASE.replace("www.", "")): links.add(u.replace("https://quatreepet", "https://www.quatreepet"))
    return [l for l in linhas if l], links

fila = [BASE + "/produtos/cao", BASE + "/produtos/gato"]
vistos, produtos = set(), []
prof = {u: 0 for u in fila}
while fila:
    u = fila.pop(0)
    if u in vistos: continue
    vistos.add(u)
    try: linhas, links = ler(u)
    except Exception as e: print("erro", u, e); continue
    time.sleep(3)
    if any("COMPOSIÇÃO BÁSICA" in l.upper() for l in linhas):
        produtos.append({"url": u, "texto": linhas[:260]})
    if prof[u] >= 2: continue
    for l in sorted(links):
        if l in vistos or l in prof: continue
        if re.search(r"/(blog|contato|onde-comprar|pol|sobre|trabalhe|faq|satisfa|seja|revend|account|cart)", l, re.I): continue
        prof[l] = prof[u] + 1; fila.append(l)
pathlib.Path("composicao").mkdir(exist_ok=True)
json.dump(produtos, open("composicao/quatree_composicao.json", "w"), ensure_ascii=False, indent=1)
print(len(vistos), "páginas;", len(produtos), "produtos com composição")
