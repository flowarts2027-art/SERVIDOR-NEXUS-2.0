"""Gera cloudflare/src/reels-catalog.js a partir dos modelos desta pasta (registry-item.json + pt.json).

Rode depois de acrescentar ou mudar um modelo:  python scripts/video/modelos-hyperframes/build_catalogo.py
Cada modelo precisa de um pt.json com titulo, descricao e, para cada campo, rotulo e padrao.
Imagem com padrao "" fica escondida quando vazia; padrao null usa a imagem que vem no modelo.
"""
import json, pathlib

AQUI = pathlib.Path(__file__).resolve().parent
SAIDA = AQUI.parents[2] / "cloudflare" / "src" / "reels-catalog.js"


def catalogo():
    modelos = []
    for pasta in sorted(p for p in AQUI.iterdir() if (p / "pt.json").exists()):
        item = json.loads((pasta / "registry-item.json").read_text(encoding="utf-8"))
        pt = json.loads((pasta / "pt.json").read_text(encoding="utf-8"))
        campos = []
        for v in item.get("variables", []):
            c = pt["campos"][v["id"]]
            tipo = "imagem" if v["type"] == "image" else "cor" if v["type"] == "color" else "opcao" if v["type"] == "select" else "elenco" if v["type"] == "cast" else "texto"
            campo = {"id": v["id"], "tipo": tipo, "rotulo": c["rotulo"], "padrao": c["padrao"]}
            if tipo == "opcao":
                campo["opcoes"] = [{"id": i, "nome": n} for i, n in c["opcoes"]]
            if tipo == "texto":
                campo["max"] = int(c["max"]) if c.get("max") else min(160, max(40, len(c["padrao"] or "") * 2))
            campos.append(campo)
        dims = item.get("dimensions") or {"width": 1080, "height": 1920}
        modelos.append({"id": pasta.name, "titulo": pt["titulo"], "descricao": pt["descricao"],
                        "duracao": round(float(item.get("duration") or 10), 2),
                        "largura": dims["width"], "altura": dims["height"], "campos": campos,
                        **({"duracaoVariavel": True} if pt.get("duracaoVariavel") else {}),
                        # histórias prontas (01/01/2027): fala por história e clientes que veem o modelo
                        **({"soPara": pt["soPara"]} if pt.get("soPara") else {}),
                        **({"historias": pt["historias"]} if pt.get("historias") else {})})
    return modelos


if __name__ == "__main__":
    dados = json.dumps(catalogo(), ensure_ascii=False, indent=1)
    SAIDA.write_text("// Gerado por scripts/video/modelos-hyperframes/build_catalogo.py. Não edite à mão.\n"
                     "export const REELS_MODELOS = Object.freeze(" + dados + ");\n", encoding="utf-8")
    print("ok:", SAIDA)
