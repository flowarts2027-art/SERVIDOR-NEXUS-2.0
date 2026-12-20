"""Põe no banco o "giro 3D" de uma raça (vídeo do Flow com a câmera girando em volta do pet, Rodrigo 20/12/2026).
Uso: python add_giro.py RACA ESPECIE PORTE "Nome da raça"   (o vídeo já deve estar em public/banco/pets/giros/RACA-giro.mp4)
Escreve uma linha no começo da lista "imagens" de public/banco/indice.json, sem reformatar o resto do arquivo."""
import json, pathlib, sys

raiz = pathlib.Path(__file__).resolve().parents[2]
indice = raiz / "public/banco/indice.json"
raca, especie, porte, nome = sys.argv[1:5]
arquivo = f"/banco/pets/giros/{raca}-giro.mp4"
if not (raiz / "public" / arquivo.lstrip("/")).exists():
    raise SystemExit("vídeo não encontrado: " + arquivo)
txt = indice.read_text(encoding="utf-8")
if arquivo in txt:
    raise SystemExit("já está no banco: " + arquivo)
item = {"marca": "Pets", "linha": "Giros 3D", "tipo": "giro", "especie": especie, "raca": [raca], "porte": porte,
        "nome": f"{nome} girando (3D, Flow)", "arquivo": arquivo, "origem": "Flow", "video": True}
marca = '"imagens": [\n'
assert marca in txt
txt = txt.replace(marca, marca + "  " + json.dumps(item, ensure_ascii=False, separators=(",", ":")) + ",\n", 1)
json.loads(txt)  # confere se o arquivo continua válido
indice.write_text(txt, encoding="utf-8")
print("ok:", arquivo)
