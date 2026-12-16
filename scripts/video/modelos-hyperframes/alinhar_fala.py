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
if len(linhas) < 2:
    sys.exit(0)

from faster_whisper import WhisperModel  # noqa: E402

modelo = WhisperModel("base", device="cpu", compute_type="int8")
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
    if o is None or o >= len(tempo_letra):
        sys.exit(0)
    tempos.append(round(max(0.0, tempo_letra[o] - 0.05), 2))

if any(b <= a for a, b in zip(tempos, tempos[1:])):
    print("tempos fora de ordem, fica a conta pelas letras:", tempos)
    sys.exit(0)
json.dump(tempos, open(saida, "w"))
# Legenda palavra por palavra (grande, sincronizada) + entrada das cenas de articulações/musculatura na palavra falada
legenda = [{"palavra": orig, "inicio": round(ini, 3), "fim": round(fim, 3)} for _p, ini, fim, orig in completas if orig]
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
