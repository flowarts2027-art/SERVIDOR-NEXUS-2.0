"""Põe em campos.json o segundo em que cada cena da narração começa (11/12/2026).

Uso: DV=<duração da voz> tempos_cenas.py CAMPOS.json TEXTO.txt [TEMPOS.json]

Cada linha do texto da narração é uma cena. Se TEMPOS.json existir (voz clonada ou Microsoft feitas
cena por cena), usa os tempos exatos. Senão (voz do Gemini, feita inteira), divide a voz pelas letras
de cada linha. O vídeo começa a voz 0,3 s depois do início, por isso soma 0,3.
Grava em campos["temposCenas"] uma lista "0.3,4.12,7.9" (vazia quando há uma cena só).
"""
import json, os, sys

campos_arq, texto_arq = sys.argv[1], sys.argv[2]
tempos_arq = sys.argv[3] if len(sys.argv) > 3 else ""
ATRASO = 0.3
dv = float(os.environ.get("DV") or 0)

linhas = []
if os.path.exists(texto_arq):
    linhas = [l.strip() for l in open(texto_arq, encoding="utf-8").read().splitlines() if l.strip()]

tempos = []
if tempos_arq and os.path.exists(tempos_arq):
    try:
        tempos = [float(x) for x in json.load(open(tempos_arq))]
    except (ValueError, TypeError):
        tempos = []
if not tempos and len(linhas) > 1 and dv > 0:
    total = sum(len(l) for l in linhas) or 1
    acum = 0
    for l in linhas:
        tempos.append(round(dv * acum / total, 2))
        acum += len(l)

c = json.load(open(campos_arq))
# Whisper (faster-whisper, gratuito): legenda palavra por palavra e palavras-chave das cenas extras, com o mesmo atraso da voz
palavras_arq = (tempos_arq + ".palavras.json") if tempos_arq else ""
if palavras_arq and os.path.exists(palavras_arq):
    try:
        dados = json.load(open(palavras_arq, encoding="utf-8"))
        legenda = [{"palavra": p["palavra"], "inicio": round(p["inicio"] + ATRASO, 3), "fim": round(p["fim"] + ATRASO, 3)} for p in dados.get("legendaPalavras", [])]
        chave = {k: (round(v + ATRASO, 3) if isinstance(v, (int, float)) else None) for k, v in dados.get("temposPalavrasChave", {}).items()}
        c["legendaPalavras"] = json.dumps(legenda, ensure_ascii=False)
        c["temposPalavrasChave"] = json.dumps(chave, ensure_ascii=False)
    except (ValueError, TypeError, KeyError):
        pass
c["temposCenas"] = ",".join(str(round(t + ATRASO, 2)) for t in tempos) if len(tempos) > 1 else ""
json.dump(c, open(campos_arq, "w"), ensure_ascii=False)
print("cenas:", len(tempos), c["temposCenas"])
