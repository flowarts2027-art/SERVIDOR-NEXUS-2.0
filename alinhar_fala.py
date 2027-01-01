"""Ouve a narração pronta e grava o segundo em que cada LINHA do texto começa (11/12/2026).

Uso: alinhar_fala.py VOZ TEXTO.txt SAIDA.tempos.json

A voz do Gemini é feita inteira, de uma vez; antes o tempo de cada cena era adivinhado pelas letras e a cena
trocava fora da hora. Aqui o Whisper (faster-whisper, roda no processador, grátis) transcreve a voz com o tempo
de cada palavra, e o texto de cada linha é casado com a transcrição (mesmo com pequenas diferenças, como
"16%" falado "dezesseis por cento"). Se algo falhar, não grava nada e o vídeo usa a conta pelas letras.
"""
import difflib, json, re, sys, unicodedata

voz, texto_arq, saida = sys.argv[1], sys.argv[2], sys.argv[3]


def norm(t):
    t = unicodedata.normalize("NFD", t.lower())
    t = "".join(ch for ch in t if unicodedata.category(ch) != "Mn")
    return re.sub(r"[^a-z0-9]", "", t)


linhas = [l.strip() for l in open(texto_arq, encoding="utf-8").read().splitlines() if l.strip()]
# "Você na câmera" (01/01/2027): sem texto escrito, a legenda sai do que o Whisper ouviu
OUVIR = len(linhas) < 2 and len(sys.argv) > 4 and sys.argv[4] == "--ouvir"
if len(linhas) < 2 and not OUVIR:
    sys.exit(0)

from faster_whisper import WhisperModel  # noqa: E402

modelo = WhisperModel("small" if OUVIR else "base", device="cpu", compute_type="int8")
# 12/12/2026: o Whisper quebrava ao abrir o arquivo (versão nova do PyAV: "metadata_errors"), e os tempos
# caíam na conta das letras. Agora o ffmpeg lê a voz e o Whisper recebe o som pronto, sem abrir arquivo.
import subprocess  # noqa: E402
import numpy as np  # noqa: E402
bruto = subprocess.run(["ffmpeg", "-v", "error", "-i", voz, "-ac", "1", "-ar", "16000", "-f", "s16le", "-"],
                       capture_output=True, check=True).stdout
som = np.frombuffer(bruto, np.int16).astype(np.float32) / 32768.0
segs, _ = modelo.transcribe(som, language="pt", word_timestamps=True, vad_filter=False, beam_size=1)
completas = [(norm(w.word), w.start, w.end, w.word.strip()) for s in segs for w in (s.words or []) if norm(w.word)]
palavras = [(ini, p) for p, ini, _fim, _orig in completas]
if not palavras:
    sys.exit(0)
if OUVIR:
    if linhas:  # texto numa linha só: corta nas frases
        linhas = [f.strip() for f in re.split(r"(?<=[.!?])\s+", linhas[0]) if f.strip()]
    if len(linhas) < 2:
        linhas, atual = [], []
        for _p, _i, _f, orig in completas:
            atual.append(orig)
            if re.search(r"[.!?]$", orig):
                linhas.append(" ".join(atual)); atual = []
        if atual:
            linhas.append(" ".join(atual))
    open(texto_arq, "w", encoding="utf-8").write("\n".join(linhas))
    if len(linhas) < 2:
        leg = [{"palavra": o, "inicio": round(i, 3), "fim": round(f, 3)} for _p, i, f, o in completas]
        json.dump([0.0], open(saida, "w"))
        json.dump({"legendaPalavras": leg, "temposPalavrasChave": {}}, open(saida + ".palavras.json", "w"), ensure_ascii=False)
        sys.exit(0)

# texto ouvido, letra por letra, com o tempo da palavra de cada letra
ouvido, tempo_letra = "", []
for ini, p in palavras:
    ouvido += p
    tempo_letra += [ini] * len(p)

# texto escrito, com o começo de cada linha
escrito, comeco = "", []
for l in linhas:
    comeco.append(len(escrito))
    escrito += norm(l)

blocos = difflib.SequenceMatcher(None, escrito, ouvido, autojunk=False).get_matching_blocks()


def no_ouvido(pos):
    """Leva uma posição do texto escrito para o texto ouvido (pelo trecho igual mais próximo)."""
    melhor = None
    for a, b, n in blocos:
        if n == 0:
            continue
        if a <= pos < a + n:
            return b + (pos - a)
        if a >= pos and (melhor is None or a - pos < melhor[0]):
            melhor = (a - pos, b)
    return melhor[1] if melhor else None


tempos = []
for k, pos in enumerate(comeco):
    if k == 0:
        tempos.append(0.0)
        continue
    o = no_ouvido(pos)
    tempos.append(None if o is None or o >= len(tempo_letra) else round(max(0.0, tempo_letra[o] - 0.05), 2))

# 16/12/2026 (GILTEC): o casamento letra por letra às vezes errava a troca de cena em mais de 1 s (o Whisper ouve
# "Geoteque" no lugar de GILTEC e o difflib pula para outro trecho). A voz do Gemini faz uma pausa entre uma
# frase e outra: cada troca de cena agora encosta na pausa mais próxima (até 1,5 s de distância). Se o casamento
# falhar, usa as maiores pausas da voz, em ordem.
pausas = [(completas[i][2], completas[i + 1][1]) for i in range(len(completas) - 1)
          if completas[i + 1][1] - completas[i][2] >= 0.12]
usadas = set()
for k in range(1, len(tempos)):
    e = tempos[k]
    if e is None:
        continue
    cand = [(abs(b - e), j) for j, (a, b) in enumerate(pausas) if j not in usadas and abs(b - e) <= 1.5
            and (k == 1 or tempos[k - 1] is None or b > tempos[k - 1] + 0.5)]
    if cand:
        j = min(cand)[1]
        usadas.add(j)
        tempos[k] = round(max(0.0, pausas[j][1] - 0.05), 2)
if any(t is None for t in tempos) or any(b <= a for a, b in zip(tempos, tempos[1:])):
    maiores = sorted(sorted(range(len(pausas)), key=lambda j: pausas[j][0] - pausas[j][1])[:len(linhas) - 1])
    if len(maiores) == len(linhas) - 1:
        tempos = [0.0] + [round(max(0.0, pausas[j][1] - 0.05), 2) for j in maiores]
if any(t is None for t in tempos) or any(b <= a for a, b in zip(tempos, tempos[1:])):
    print("tempos fora de ordem, fica a conta pelas letras:", tempos)
    sys.exit(0)
json.dump(tempos, open(saida, "w"))


def legenda_escrita():
    """Legenda com as palavras do TEXTO (nunca o que o Whisper ouviu: ele escrevia "Geoteque" e "a luga").
    O Whisper só dá o tempo: dentro de cada linha, a palavra escrita cai no ponto da fala proporcional às letras."""
    fim_voz = completas[-1][2]
    saida_leg = []
    for k, linha in enumerate(linhas):
        t0 = tempos[k]
        t1 = tempos[k + 1] if k + 1 < len(tempos) else fim_voz + 0.05
        ditas = [w for w in completas if t0 - 0.05 <= w[1] < t1]
        escritas = [w for w in linha.split() if norm(w)]
        if not escritas:
            continue
        # pontos (letra acumulada, segundo) da fala desta linha
        pts, acc = [], 0
        for p, a, b, _o in ditas:
            pts.append((acc, a))
            acc += len(p)
            pts.append((acc, b))
        if not pts:
            pts, acc = [(0, t0 + 0.1), (1, max(t0 + 0.2, t1 - 0.1))], 1

        def tempo(x):
            for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
                if x <= x1:
                    return y0 if x1 == x0 else y0 + (y1 - y0) * (x - x0) / (x1 - x0)
            return pts[-1][1]
        total = sum(len(norm(w)) for w in escritas)
        c = 0
        for w in escritas:
            n = len(norm(w))
            a, b = tempo(acc * c / total), tempo(acc * (c + n) / total)
            c += n
            saida_leg.append({"palavra": w, "inicio": round(a, 3), "fim": round(max(b, a + 0.12), 3)})
    return saida_leg


# Legenda palavra por palavra (grande, sincronizada) + entrada das cenas de articulações/musculatura na palavra falada
legenda = legenda_escrita()
def primeira(termos):
    for p, ini, _fim, _orig in completas:
        if any(t in p for t in termos):
            return round(ini, 3)
    return None
chave = {"articulacoes": primeira(["glicosamina", "condroitina", "articulac", "estrutura"]), "musculatura": primeira(["whey", "bcaa", "forca", "muscular"])}
if chave["articulacoes"] is not None and chave["musculatura"] is not None and chave["musculatura"] <= chave["articulacoes"]:
    chave["musculatura"] = None  # glicosamina uma vez só, antes do whey
open(saida + ".palavras.json", "w").write(json.dumps({"legendaPalavras": legenda, "temposPalavrasChave": chave}, ensure_ascii=False))
print("whisper:", " | ".join(f"{t:.2f}s {l[:30]}" for t, l in zip(tempos, linhas)))
